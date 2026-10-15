'use strict';
const { msg } = require('./db');
const { token, normalizePhone, isFrenchMobile, prettyPhone, isSendWindow, parisParts, euros, fill, DAY } = require('./util');

/** Jours après l'envoi du devis où partent les relances. */
const RELANCE_DAYS = [3, 7, 15];
/** Un devis sans aucune réponse est classé "sans suite" ce nombre de jours après l'envoi. */
const CLOSE_AFTER_DAYS = 21;
/** Rappel de la demande d'avis, en jours. */
const REVIEW_REMINDER_DAYS = 3;
/** Si un client appelé depuis un mobile n'a rien laissé, on prévient l'artisan après ce délai. */
const LEAD_SILENT_MINUTES = 90;

const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];

class UserError extends Error {}

function createService({ db, config, notifier, log = console }) {
  const iso = (d) => d.toISOString();
  const link = (p) => `${config.appUrl}${p}`;
  // Dans les SMS, le lien sans "https://" : les téléphones le reconnaissent et cela économise 8 caractères.
  const smsLink = (p) => link(p).replace(/^https:\/\//, '');
  const vars = (a, extra = {}) => ({ entreprise: a.company, prenom: a.first_name, ...extra });
  const firstWord = (name) => String(name || '').trim();

  const q = {
    artisanById: db.prepare('SELECT * FROM artisans WHERE id = ?'),
    artisanByToken: db.prepare('SELECT * FROM artisans WHERE token = ? AND active = 1'),
    artisanByNumber: db.prepare('SELECT * FROM artisans WHERE twilio_number = ? AND active = 1'),
    leadByCode: db.prepare('SELECT * FROM leads WHERE code = ?'),
    leadByCall: db.prepare('SELECT * FROM leads WHERE call_sid = ?'),
    quoteByCode: db.prepare('SELECT * FROM quotes WHERE code = ?'),
    reviewByCode: db.prepare('SELECT * FROM reviews WHERE code = ?')
  };

  // ---------- Artisans ----------
  function saveArtisan(input, id = null) {
    const { senderName } = require('./util');
    const company = String(input.company || '').trim();
    const first = String(input.first_name || '').trim();
    if (!company || !first) throw new UserError("Le nom de l'entreprise et le prénom sont obligatoires.");
    const sender = senderName(input.sender || company);
    if (!sender) throw new UserError("Nom d'expéditeur SMS invalide : 3 à 11 lettres ou chiffres, avec au moins une lettre.");
    const phone = input.phone ? normalizePhone(input.phone) : null;
    if (input.phone && !phone) throw new UserError("Le numéro de portable de l'artisan n'est pas valide.");
    const twilio = input.twilio_number ? normalizePhone(input.twilio_number) : null;
    if (input.twilio_number && !twilio) throw new UserError('Le numéro Twilio n\'est pas valide.');
    const review = String(input.review_url || '').trim();
    if (review && !/^https:\/\//.test(review)) throw new UserError("Le lien d'avis Google doit commencer par https://");
    const row = {
      company, first_name: first, sender, phone, email: String(input.email || '').trim() || null,
      twilio_number: twilio, review_url: review || null,
      msg_missed: input.msg_missed || null, msg_r1: input.msg_r1 || null, msg_r2: input.msg_r2 || null,
      msg_r3: input.msg_r3 || null, msg_review: input.msg_review || null, msg_review2: input.msg_review2 || null,
      greeting: input.greeting || null,
      notify_sms: input.notify_sms ? 1 : 0, notify_email: input.notify_email ? 1 : 0,
      active: input.active === undefined ? 1 : (input.active ? 1 : 0)
    };
    try {
      if (id) {
        db.prepare(`UPDATE artisans SET company=@company, first_name=@first_name, sender=@sender, phone=@phone, email=@email,
          twilio_number=@twilio_number, review_url=@review_url, msg_missed=@msg_missed, msg_r1=@msg_r1, msg_r2=@msg_r2,
          msg_r3=@msg_r3, msg_review=@msg_review, msg_review2=@msg_review2, greeting=@greeting, notify_sms=@notify_sms,
          notify_email=@notify_email, active=@active WHERE id=@id`).run({ ...row, id });
        return q.artisanById.get(id);
      }
      const info = db.prepare(`INSERT INTO artisans (token, company, first_name, sender, phone, email, twilio_number, review_url,
          msg_missed, msg_r1, msg_r2, msg_r3, msg_review, msg_review2, greeting, notify_sms, notify_email, active, created_at)
        VALUES (@token, @company, @first_name, @sender, @phone, @email, @twilio_number, @review_url, @msg_missed, @msg_r1, @msg_r2,
          @msg_r3, @msg_review, @msg_review2, @greeting, @notify_sms, @notify_email, @active, @created_at)`)
        .run({ ...row, token: token(28), created_at: iso(new Date()) });
      return q.artisanById.get(info.lastInsertRowid);
    } catch (e) {
      if (/UNIQUE.*twilio_number/.test(e.message)) throw new UserError('Ce numéro Twilio est déjà attribué à un autre artisan.');
      throw e;
    }
  }

  // ---------- Appels manqués ----------
  async function missedCall({ artisan, from, callSid, now = new Date() }) {
    if (callSid) {
      const existing = q.leadByCall.get(callSid);
      if (existing) return existing;
    }
    let caller = normalizePhone(from);
    // Si l'opérateur transmet le numéro de l'artisan au lieu de celui du client, on ne peut pas répondre par SMS.
    if (caller && artisan.phone && caller === artisan.phone) caller = null;
    const code = token(8);
    const info = db.prepare(`INSERT INTO leads (artisan_id, code, caller, call_sid, created_at) VALUES (?, ?, ?, ?, ?)`)
      .run(artisan.id, code, caller, callSid || null, iso(now));
    const lead = db.prepare('SELECT * FROM leads WHERE id = ?').get(info.lastInsertRowid);

    if (caller && isFrenchMobile(caller)) {
      await notifier.sms({
        artisan, to: caller, kind: 'appel_manque', now,
        content: fill(msg(artisan, 'msg_missed'), vars(artisan, { lien: smsLink(`/d/${code}`) }))
      });
      db.prepare('UPDATE leads SET sms_sent = 1 WHERE id = ?').run(lead.id);
    } else {
      const who = caller ? `d'un fixe (${prettyPhone(caller)})` : "d'un numéro masqué";
      await notifier.alertArtisan(artisan, {
        now,
        smsText: `Appel manqué ${who}. Pas de SMS possible : rappelez-le ou écoutez son message : ${link(`/a/${artisan.token}`)}`,
        subject: `Appel manqué ${who}`
      });
    }
    return q.leadByCode.get(code);
  }

  async function recording({ callSid, recordingSid, recordingUrl, duration, now = new Date() }) {
    const lead = callSid && q.leadByCall.get(callSid);
    if (!lead) return null;
    const secs = Number(duration) || 0;
    if (secs < 2) return lead; // rien d'enregistré
    db.prepare('UPDATE leads SET recording_sid = ?, recording_url = ?, recording_duration = ? WHERE id = ?')
      .run(recordingSid || null, recordingUrl || null, secs, lead.id);
    const artisan = q.artisanById.get(lead.artisan_id);
    const who = lead.caller ? prettyPhone(lead.caller) : 'numéro masqué';
    await notifier.alertArtisan(artisan, {
      now,
      smsText: `Message vocal de ${who} (${secs} s). Écoutez-le : ${link(`/a/${artisan.token}`)}`,
      subject: `Nouveau message vocal de ${who}`
    });
    return q.leadByCode.get(lead.code);
  }

  async function submitLeadForm(code, input, now = new Date()) {
    const lead = q.leadByCode.get(code);
    if (!lead) throw new UserError('Ce lien n\'est plus valide.');
    const name = String(input.name || '').trim().slice(0, 80);
    const need = String(input.need || '').trim().slice(0, 1000);
    const city = String(input.city || '').trim().slice(0, 80);
    const availability = String(input.availability || '').trim().slice(0, 120);
    if (!name || !need) throw new UserError('Merci d\'indiquer votre nom et votre besoin.');
    db.prepare(`UPDATE leads SET name=?, need=?, city=?, availability=?, status='formulaire', form_at=? WHERE id=?`)
      .run(name, need, city, availability, iso(now), lead.id);
    const artisan = q.artisanById.get(lead.artisan_id);
    const phone = lead.caller ? prettyPhone(lead.caller) : '';
    await notifier.alertArtisan(artisan, {
      now,
      smsText: `Nouvelle demande : ${name}${city ? ' (' + city + ')' : ''} ${phone} - ${need.slice(0, 90)}${need.length > 90 ? '...' : ''}`,
      subject: `Nouvelle demande de ${name}`,
      emailText: `Nouvelle demande reçue après un appel manqué.\n\nNom : ${name}\nTéléphone : ${phone}\nVille : ${city}\nDisponibilité : ${availability}\n\nBesoin :\n${need}\n\nVotre espace : ${link(`/a/${artisan.token}`)}`
    });
    return q.leadByCode.get(code);
  }

  function markLeadHandled(artisan, id, now = new Date()) {
    db.prepare(`UPDATE leads SET status='traite', handled_at=? WHERE id=? AND artisan_id=?`).run(iso(now), id, artisan.id);
  }

  // ---------- Devis ----------
  function createQuote(artisan, input, now = new Date()) {
    const client = String(input.client_name || '').trim().slice(0, 80);
    const phone = normalizePhone(input.phone);
    const amount = Math.max(0, Number(String(input.amount || '0').replace(/\s/g, '').replace(',', '.')) || 0);
    if (!client) throw new UserError('Indiquez le nom du client.');
    if (!phone || !isFrenchMobile(phone)) throw new UserError('Indiquez un numéro de portable valide (06 ou 07).');
    let sent = now;
    if (input.sent_on) {
      const d = new Date(`${input.sent_on}T12:00:00`);
      if (!isNaN(d) && d <= now && now - d < 60 * DAY) sent = d;
    }
    const code = token(8);
    db.prepare(`INSERT INTO quotes (artisan_id, code, client_name, phone, job, amount, sent_at, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)`).run(artisan.id, code, client, phone, String(input.job || '').trim().slice(0, 120), amount, iso(sent), iso(now));
    return q.quoteByCode.get(code);
  }

  async function answerQuote(code, answer, note, now = new Date()) {
    const quote = q.quoteByCode.get(code);
    if (!quote) throw new UserError('Ce lien n\'est plus valide.');
    if (!['interesse', 'question', 'refuse'].includes(answer)) throw new UserError('Réponse inconnue.');
    if (quote.answered_at) return quote; // déjà répondu : on ne prévient pas deux fois
    const status = answer === 'refuse' ? 'refuse' : answer;
    const cleanNote = String(note || '').trim().slice(0, 500);
    db.prepare(`UPDATE quotes SET status=?, answer=?, answer_note=?, answered_at=? WHERE id=?`)
      .run(status, answer, cleanNote || null, iso(now), quote.id);
    const artisan = q.artisanById.get(quote.artisan_id);
    const label = { interesse: 'est intéressé, à rappeler pour fixer une date', question: 'a une question, à rappeler', refuse: 'ne donne pas suite' }[answer];
    await notifier.alertArtisan(artisan, {
      now,
      smsText: `Devis ${euros(quote.amount)} : ${quote.client_name} ${label}. ${prettyPhone(quote.phone)}${cleanNote ? ' - "' + cleanNote.slice(0, 80) + '"' : ''}`,
      subject: `Réponse au devis : ${quote.client_name}`
    });
    return q.quoteByCode.get(code);
  }

  function setQuoteStatus(artisan, id, status, now = new Date()) {
    if (!['signe', 'perdu', 'stoppe', 'en_attente'].includes(status)) throw new UserError('Statut inconnu.');
    const closed = status === 'en_attente' ? null : iso(now);
    db.prepare('UPDATE quotes SET status=?, closed_at=? WHERE id=? AND artisan_id=?').run(status, closed, id, artisan.id);
  }

  // ---------- Avis ----------
  async function createReview(artisan, input, now = new Date()) {
    if (!artisan.review_url) throw new UserError("Le lien d'avis Google n'est pas encore configuré pour votre entreprise.");
    const client = String(input.client_name || '').trim().slice(0, 80);
    const phone = normalizePhone(input.phone);
    if (!client) throw new UserError('Indiquez le nom du client.');
    if (!phone || !isFrenchMobile(phone)) throw new UserError('Indiquez un numéro de portable valide (06 ou 07).');
    const already = db.prepare(`SELECT 1 FROM reviews WHERE artisan_id=? AND phone=? AND created_at > ?`)
      .get(artisan.id, phone, iso(new Date(now - 180 * DAY)));
    if (already) throw new UserError('Une demande d\'avis a déjà été envoyée à ce client ces 6 derniers mois.');
    const code = token(8);
    db.prepare(`INSERT INTO reviews (artisan_id, code, client_name, phone, job, quote_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
      .run(artisan.id, code, client, phone, String(input.job || '').trim().slice(0, 120), input.quote_id || null, iso(now));
    if (input.quote_id) {
      db.prepare(`UPDATE quotes SET status='signe', closed_at=COALESCE(closed_at, ?) WHERE id=? AND artisan_id=?`).run(iso(now), input.quote_id, artisan.id);
    }
    await sendDueReviews(now);
    return q.reviewByCode.get(code);
  }

  function reviewClick(code, now = new Date()) {
    const r = q.reviewByCode.get(code);
    if (!r) return null;
    if (!r.clicked_at) db.prepare(`UPDATE reviews SET status='clique', clicked_at=? WHERE id=?`).run(iso(now), r.id);
    const a = q.artisanById.get(r.artisan_id);
    return a && a.review_url;
  }

  // ---------- Tâches planifiées ----------
  async function sendDueRelances(now) {
    if (!isSendWindow(now)) return 0;
    const pending = db.prepare(`SELECT q.*, a.id AS a_id FROM quotes q JOIN artisans a ON a.id = q.artisan_id
      WHERE q.status = 'en_attente' AND q.relances < ? AND a.active = 1`).all(RELANCE_DAYS.length);
    let sent = 0;
    for (const quote of pending) {
      const age = (now - new Date(quote.sent_at)) / DAY;
      if (age < RELANCE_DAYS[quote.relances]) continue;
      // Une seule relance à la fois, et au moins 2 jours d'écart (si un devis est saisi en retard).
      if (quote.last_relance_at && now - new Date(quote.last_relance_at) < 2 * DAY) continue;
      const n = quote.relances + 1;
      const claimed = db.prepare(`UPDATE quotes SET relances = ?, last_relance_at = ? WHERE id = ? AND relances = ? AND status = 'en_attente'`)
        .run(n, iso(now), quote.id, quote.relances);
      if (!claimed.changes) continue;
      const artisan = q.artisanById.get(quote.artisan_id);
      await notifier.sms({
        artisan, to: quote.phone, kind: `relance_${n}`, now,
        content: fill(msg(artisan, `msg_r${n}`), vars(artisan, { client: firstWord(quote.client_name), lien: smsLink(`/r/${quote.code}`) }))
      });
      sent++;
    }
    return sent;
  }

  function closeStaleQuotes(now) {
    return db.prepare(`UPDATE quotes SET status='sans_suite', closed_at=? WHERE status='en_attente' AND relances >= ? AND sent_at < ?`)
      .run(iso(now), RELANCE_DAYS.length, iso(new Date(now - CLOSE_AFTER_DAYS * DAY))).changes;
  }

  async function sendDueReviews(now) {
    if (!isSendWindow(now)) return 0;
    let sent = 0;
    const toAsk = db.prepare(`SELECT r.* FROM reviews r JOIN artisans a ON a.id = r.artisan_id WHERE r.status = 'a_envoyer' AND a.active = 1`).all();
    for (const r of toAsk) {
      const claimed = db.prepare(`UPDATE reviews SET status='envoye', asked_at=? WHERE id=? AND status='a_envoyer'`).run(iso(now), r.id);
      if (!claimed.changes) continue;
      const artisan = q.artisanById.get(r.artisan_id);
      await notifier.sms({
        artisan, to: r.phone, kind: 'avis', now,
        content: fill(msg(artisan, 'msg_review'), vars(artisan, { client: firstWord(r.client_name), lien: smsLink(`/avis/${r.code}`) }))
      });
      sent++;
    }
    const toRemind = db.prepare(`SELECT r.* FROM reviews r JOIN artisans a ON a.id = r.artisan_id
      WHERE r.status = 'envoye' AND r.reminded_at IS NULL AND r.asked_at < ? AND a.active = 1`).all(iso(new Date(now - REVIEW_REMINDER_DAYS * DAY)));
    for (const r of toRemind) {
      const claimed = db.prepare(`UPDATE reviews SET reminded_at=? WHERE id=? AND reminded_at IS NULL AND status='envoye'`).run(iso(now), r.id);
      if (!claimed.changes) continue;
      const artisan = q.artisanById.get(r.artisan_id);
      await notifier.sms({
        artisan, to: r.phone, kind: 'avis_rappel', now,
        content: fill(msg(artisan, 'msg_review2'), vars(artisan, { client: firstWord(r.client_name), lien: smsLink(`/avis/${r.code}`) }))
      });
      sent++;
    }
    return sent;
  }

  /** Client appelé depuis un mobile mais qui n'a rien laissé : on prévient l'artisan pour qu'il rappelle. */
  async function alertSilentLeads(now) {
    const rows = db.prepare(`SELECT l.* FROM leads l JOIN artisans a ON a.id = l.artisan_id
      WHERE l.status = 'nouveau' AND l.sms_sent = 1 AND l.recording_url IS NULL AND l.created_at < ? AND a.active = 1`)
      .all(iso(new Date(now - LEAD_SILENT_MINUTES * 60e3)));
    for (const l of rows) {
      const claimed = db.prepare(`UPDATE leads SET status='sans_reponse' WHERE id=? AND status='nouveau'`).run(l.id);
      if (!claimed.changes) continue;
      const artisan = q.artisanById.get(l.artisan_id);
      await notifier.alertArtisan(artisan, {
        now,
        smsText: `Appel manqué de ${prettyPhone(l.caller)} : le client n'a pas laissé de demande. Rappelez-le quand vous pouvez.`,
        subject: `Appel manqué à rappeler : ${prettyPhone(l.caller)}`
      });
    }
    return rows.length;
  }

  function monthRange(y, m) {
    // Bornes du mois à Paris, converties en UTC (marge d'une heure ou deux sans conséquence pour un bilan).
    const start = new Date(Date.UTC(y, m - 1, 1, -1));
    const end = new Date(Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1, -1));
    return [iso(start), iso(end)];
  }

  function stats(artisanId, startIso, endIso) {
    const one = (sql) => db.prepare(sql).get(artisanId, startIso, endIso);
    return {
      calls: one(`SELECT COUNT(*) n FROM leads WHERE artisan_id=? AND created_at>=? AND created_at<?`).n,
      forms: one(`SELECT COUNT(*) n FROM leads WHERE artisan_id=? AND form_at>=? AND form_at<?`).n,
      voicemails: one(`SELECT COUNT(*) n FROM leads WHERE artisan_id=? AND recording_url IS NOT NULL AND created_at>=? AND created_at<?`).n,
      relances: one(`SELECT COUNT(*) n FROM messages WHERE artisan_id=? AND kind LIKE 'relance_%' AND status!='erreur' AND created_at>=? AND created_at<?`).n,
      answers: one(`SELECT COUNT(*) n FROM quotes WHERE artisan_id=? AND answered_at>=? AND answered_at<?`).n,
      signed: one(`SELECT COUNT(*) n FROM quotes WHERE artisan_id=? AND status='signe' AND relances>0 AND closed_at>=? AND closed_at<?`).n,
      signedAmount: one(`SELECT COALESCE(SUM(amount),0) n FROM quotes WHERE artisan_id=? AND status='signe' AND relances>0 AND closed_at>=? AND closed_at<?`).n,
      reviewsAsked: one(`SELECT COUNT(*) n FROM reviews WHERE artisan_id=? AND asked_at>=? AND asked_at<?`).n,
      reviewsClicked: one(`SELECT COUNT(*) n FROM reviews WHERE artisan_id=? AND clicked_at>=? AND clicked_at<?`).n
    };
  }

  function currentMonthStats(artisanId, now = new Date()) {
    const p = parisParts(now);
    const [s, e] = monthRange(p.y, p.m);
    return { label: `${MONTHS[p.m - 1]} ${p.y}`, ...stats(artisanId, s, e) };
  }

  async function sendMonthlyReports(now) {
    const p = parisParts(now);
    // Premier jour ouvré du mois (le 1er peut tomber un dimanche ou un jour férié), une seule fois par mois.
    if (p.d > 7 || !isSendWindow(now) || p.h < 10) return 0;
    const py = p.m === 1 ? p.y - 1 : p.y, pm = p.m === 1 ? 12 : p.m - 1;
    const [s, e] = monthRange(py, pm);
    const label = `${MONTHS[pm - 1]} ${py}`;
    let count = 0;
    for (const a of db.prepare('SELECT * FROM artisans WHERE active = 1').all()) {
      const key = `bilan:${a.id}:${py}-${pm}`;
      const done = db.prepare('INSERT OR IGNORE INTO meta (key, value) VALUES (?, ?)').run(key, iso(now));
      if (!done.changes) continue;
      const st = stats(a.id, s, e);
      const text = `Bilan ${label} : ${st.calls} appels manqués récupérés, ${st.relances} relances de devis, ${st.signed} devis signés après relance (${euros(st.signedAmount)}), ${st.reviewsAsked} demandes d'avis.`;
      await notifier.alertArtisan(a, { now, smsText: text, subject: `Votre bilan ${label}`, emailText: `${text}\n\nDétail : ${link(`/a/${a.token}`)}` });
      count++;
    }
    return count;
  }

  /** Suppression des données anciennes (RGPD). */
  function purge(now) {
    const limit = iso(new Date(now - config.retentionDays * DAY));
    const m = iso(new Date(now - 365 * DAY));
    return {
      leads: db.prepare('DELETE FROM leads WHERE created_at < ?').run(limit).changes,
      quotes: db.prepare(`DELETE FROM quotes WHERE created_at < ? AND status != 'en_attente'`).run(limit).changes,
      reviews: db.prepare('DELETE FROM reviews WHERE created_at < ?').run(limit).changes,
      messages: db.prepare('DELETE FROM messages WHERE created_at < ?').run(m).changes
    };
  }

  let running = false;
  async function runJobs(now = new Date()) {
    if (running) return null;
    running = true;
    try {
      const out = {
        relances: await sendDueRelances(now),
        closed: closeStaleQuotes(now),
        reviews: await sendDueReviews(now),
        silent: await alertSilentLeads(now),
        reports: await sendMonthlyReports(now)
      };
      const p = parisParts(now);
      if (p.h === 3) out.purged = purge(now);
      return out;
    } catch (e) {
      log.error('[jobs] erreur', e);
      return null;
    } finally {
      running = false;
    }
  }

  return {
    UserError, q, saveArtisan, missedCall, recording, submitLeadForm, markLeadHandled,
    createQuote, answerQuote, setQuoteStatus, createReview, reviewClick,
    runJobs, sendDueRelances, sendDueReviews, closeStaleQuotes, alertSilentLeads, sendMonthlyReports,
    stats, currentMonthStats, purge
  };
}

module.exports = { createService, UserError, RELANCE_DAYS };
