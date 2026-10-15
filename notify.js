'use strict';
const { gsm } = require('./util');

/**
 * Envoi des SMS et des emails via Brevo.
 * En mode test (DRY_RUN=1 ou pas de clé Brevo), rien n'est envoyé :
 * les messages sont seulement enregistrés et visibles dans l'administration.
 */
function createNotifier({ db, config, fetchImpl = globalThis.fetch, log = console }) {
  const insert = db.prepare(`INSERT INTO messages (artisan_id, to_number, sender, content, kind, status, error, provider_id, created_at)
    VALUES (@artisan_id, @to_number, @sender, @content, @kind, @status, @error, @provider_id, @created_at)`);
  const dryRun = config.dryRun || !config.brevoKey;

  async function sms({ artisan, to, content, kind, now = new Date() }) {
    const text = gsm(content);
    const sender = artisan ? artisan.sender : config.defaultSender;
    const row = {
      artisan_id: artisan ? artisan.id : null, to_number: to, sender, content: text, kind,
      status: 'test', error: null, provider_id: null, created_at: now.toISOString()
    };
    if (!dryRun) {
      try {
        const res = await fetchImpl('https://api.brevo.com/v3/transactionalSMS/send', {
          method: 'POST',
          headers: { 'api-key': config.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ sender, recipient: to, content: text, type: 'transactional', tag: kind, unicodeEnabled: false })
        });
        const body = await res.json().catch(() => ({}));
        if (!res.ok) {
          row.status = 'erreur';
          row.error = `${res.status} ${body.message || body.code || ''}`.trim();
        } else {
          row.status = 'envoye';
          row.provider_id = body.messageId != null ? String(body.messageId) : null;
        }
      } catch (e) {
        row.status = 'erreur';
        row.error = String(e && e.message || e);
      }
    }
    insert.run(row);
    if (row.status === 'erreur') log.error(`[sms] échec vers ${to} (${kind}) : ${row.error}`);
    else log.log(`[sms${dryRun ? ' TEST' : ''}] ${sender} -> ${to} (${kind}) : ${text}`);
    return row;
  }

  async function email({ to, subject, text }) {
    if (!to) return { status: 'ignore' };
    if (dryRun || !config.emailFrom) {
      log.log(`[email${dryRun ? ' TEST' : ' IGNORÉ (EMAIL_FROM manquant)'}] -> ${to} : ${subject}`);
      return { status: 'test' };
    }
    try {
      const res = await fetchImpl('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': config.brevoKey, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { email: config.emailFrom, name: config.emailFromName || 'Chantier Gagné' },
          to: [{ email: to }], subject, textContent: text
        })
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        log.error(`[email] échec vers ${to} : ${res.status} ${body}`);
        return { status: 'erreur' };
      }
      return { status: 'envoye' };
    } catch (e) {
      log.error(`[email] échec vers ${to} : ${e.message}`);
      return { status: 'erreur' };
    }
  }

  /** Prévient l'artisan (SMS et/ou email selon ses réglages). */
  async function alertArtisan(artisan, { smsText, subject, emailText, now }) {
    const tasks = [];
    if (artisan.notify_sms && artisan.phone) {
      tasks.push(sms({ artisan: { ...artisan, sender: config.defaultSender }, to: artisan.phone, content: smsText, kind: 'alerte_artisan', now }));
    }
    if (artisan.notify_email && artisan.email) {
      tasks.push(email({ to: artisan.email, subject, text: emailText || smsText }));
    }
    await Promise.all(tasks);
  }

  return { sms, email, alertArtisan, dryRun };
}

module.exports = { createNotifier };
