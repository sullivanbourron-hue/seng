'use strict';
const crypto = require('crypto');
const path = require('path');
const express = require('express');
const twilio = require('twilio');
const { open, msg } = require('./db');
const { createNotifier } = require('./notify');
const { createService, UserError } = require('./service');
const views = require('./views');
const { fill, normalizePhone } = require('./util');

function loadConfig(env = process.env) {
  const appUrl = String(env.APP_URL || `http://localhost:${env.PORT || 3000}`).replace(/\/+$/, '');
  return {
    port: Number(env.PORT) || 3000,
    appUrl,
    dataDir: env.DATA_DIR || path.join(__dirname, 'data'),
    adminPassword: env.ADMIN_PASSWORD || '',
    brevoKey: env.BREVO_API_KEY || '',
    emailFrom: env.EMAIL_FROM || '',
    emailFromName: env.EMAIL_FROM_NAME || 'Chantier Gagné',
    defaultSender: env.DEFAULT_SENDER || 'ALERTE',
    twilioSid: env.TWILIO_ACCOUNT_SID || '',
    twilioToken: env.TWILIO_AUTH_TOKEN || '',
    // Par sécurité, le mode test est actif tant que DRY_RUN n'est pas explicitement mis à 0.
    dryRun: String(env.DRY_RUN || '1') !== '0',
    retentionDays: Number(env.RETENTION_DAYS) || 730
  };
}

function createApp({ config, db, notifier, service, log = console }) {
  const app = express();
  app.set('trust proxy', true);
  app.disable('x-powered-by');
  app.use(express.urlencoded({ extended: false, limit: '64kb' }));
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'no-referrer');
    res.set('X-Frame-Options', 'DENY');
    next();
  });

  // ---------- Limiteur simple pour les formulaires publics ----------
  const hits = new Map();
  function limit(max, windowMs) {
    return (req, res, next) => {
      const key = `${req.ip}:${req.baseUrl}${req.route ? req.route.path : ''}`;
      const now = Date.now();
      const arr = (hits.get(key) || []).filter((t) => now - t < windowMs);
      if (arr.length >= max) return res.status(429).send(views.simpleMessage('Trop de tentatives', 'Merci de réessayer dans quelques minutes.'));
      arr.push(now);
      hits.set(key, arr);
      if (hits.size > 5000) hits.clear();
      next();
    };
  }

  const redirect = (res, url, { ok, err } = {}) => {
    const [base, hash] = url.split('#');
    const qs = new URLSearchParams();
    if (ok) qs.set('ok', ok);
    if (err) qs.set('err', err);
    const s = qs.toString();
    res.redirect(303, `${base}${s ? (base.includes('?') ? '&' : '?') + s : ''}${hash ? '#' + hash : ''}`);
  };
  const handle = (fn) => async (req, res, next) => {
    try { await fn(req, res, next); } catch (e) { next(e); }
  };

  app.get('/health', (req, res) => res.json({ ok: true, mode: config.dryRun ? 'test' : 'reel' }));
  app.get('/', (req, res) => res.send(views.simpleMessage('Chantier Gagné', 'Service de suivi des appels, devis et avis pour artisans.')));
  app.get('/robots.txt', (req, res) => res.type('text/plain').send('User-agent: *\nDisallow: /\n'));

  // ---------- Twilio : appel renvoyé vers le numéro virtuel = appel manqué ----------
  function twilioGuard(req, res, next) {
    if (!config.twilioToken) {
      if (config.dryRun) return next();
      log.error('[twilio] TWILIO_AUTH_TOKEN manquant : requête refusée');
      return res.status(403).send('Configuration incomplète');
    }
    const signature = req.get('X-Twilio-Signature') || '';
    const url = config.appUrl + req.originalUrl;
    if (!twilio.validateRequest(config.twilioToken, signature, url, req.body || {})) {
      log.error(`[twilio] signature invalide pour ${url}`);
      return res.status(403).send('Signature invalide');
    }
    next();
  }

  app.post('/twilio/voice', twilioGuard, handle(async (req, res) => {
    const vr = new twilio.twiml.VoiceResponse();
    const to = normalizePhone(req.body.To || req.body.Called);
    const artisan = to && service.q.artisanByNumber.get(to);
    if (!artisan) {
      vr.say({ language: 'fr-FR', voice: 'Polly.Lea' }, 'Bonjour, ce numéro n\'est pas attribué. Au revoir.');
      vr.hangup();
      return res.type('text/xml').send(vr.toString());
    }
    // On répond tout de suite à Twilio ; l'envoi du SMS se fait en parallèle.
    service.missedCall({ artisan, from: req.body.From, callSid: req.body.CallSid })
      .catch((e) => log.error('[twilio] appel manqué', e));
    vr.say({ language: 'fr-FR', voice: 'Polly.Lea' }, fill(msg(artisan, 'greeting'), { entreprise: artisan.company, prenom: artisan.first_name }));
    vr.record({
      maxLength: 120, playBeep: true, trim: 'trim-silence', timeout: 5,
      action: `${config.appUrl}/twilio/apres-message`,
      recordingStatusCallback: `${config.appUrl}/twilio/enregistrement`,
      recordingStatusCallbackEvent: ['completed']
    });
    vr.say({ language: 'fr-FR', voice: 'Polly.Lea' }, 'Merci, au revoir.');
    res.type('text/xml').send(vr.toString());
  }));

  app.post('/twilio/apres-message', twilioGuard, (req, res) => {
    const vr = new twilio.twiml.VoiceResponse();
    vr.say({ language: 'fr-FR', voice: 'Polly.Lea' }, 'Merci, votre message est bien enregistré. Au revoir.');
    vr.hangup();
    res.type('text/xml').send(vr.toString());
  });

  app.post('/twilio/enregistrement', twilioGuard, handle(async (req, res) => {
    await service.recording({
      callSid: req.body.CallSid, recordingSid: req.body.RecordingSid,
      recordingUrl: req.body.RecordingUrl, duration: req.body.RecordingDuration
    });
    res.status(204).end();
  }));

  // ---------- Formulaire client après appel manqué ----------
  app.get('/d/:code', (req, res) => {
    const lead = service.q.leadByCode.get(req.params.code);
    if (!lead) return res.status(404).send(views.simpleMessage('Lien expiré', 'Ce lien n\'est plus valide. Rappelez simplement l\'entreprise.'));
    res.send(views.leadForm(service.q.artisanById.get(lead.artisan_id), lead));
  });
  app.post('/d/:code', limit(10, 10 * 60e3), handle(async (req, res) => {
    const lead = service.q.leadByCode.get(req.params.code);
    if (!lead) return res.status(404).send(views.simpleMessage('Lien expiré', 'Ce lien n\'est plus valide.'));
    const artisan = service.q.artisanById.get(lead.artisan_id);
    if (!req.body.consent) return res.status(400).send(views.leadForm(artisan, lead, { error: 'Merci de cocher la case d\'accord.', values: req.body }));
    try {
      const updated = await service.submitLeadForm(req.params.code, req.body);
      res.send(views.leadForm(artisan, updated));
    } catch (e) {
      if (e instanceof UserError) return res.status(400).send(views.leadForm(artisan, lead, { error: e.message, values: req.body }));
      throw e;
    }
  }));

  // ---------- Réponse du client à une relance de devis ----------
  app.get('/r/:code', (req, res) => {
    const quote = service.q.quoteByCode.get(req.params.code);
    if (!quote) return res.status(404).send(views.simpleMessage('Lien expiré', 'Ce lien n\'est plus valide.'));
    res.send(views.quoteAnswer(service.q.artisanById.get(quote.artisan_id), quote));
  });
  app.post('/r/:code', limit(10, 10 * 60e3), handle(async (req, res) => {
    const quote = service.q.quoteByCode.get(req.params.code);
    if (!quote) return res.status(404).send(views.simpleMessage('Lien expiré', 'Ce lien n\'est plus valide.'));
    const artisan = service.q.artisanById.get(quote.artisan_id);
    try {
      const updated = await service.answerQuote(req.params.code, req.body.answer, req.body.note);
      res.send(views.quoteAnswer(artisan, updated, { done: true }));
    } catch (e) {
      if (e instanceof UserError) return res.status(400).send(views.quoteAnswer(artisan, quote, { error: e.message }));
      throw e;
    }
  }));

  // ---------- Lien d'avis (suivi du clic puis redirection vers Google) ----------
  app.get('/avis/:code', (req, res) => {
    const url = service.reviewClick(req.params.code);
    if (!url) return res.status(404).send(views.simpleMessage('Lien expiré', 'Ce lien n\'est plus valide.'));
    res.redirect(302, url);
  });

  // ---------- Espace artisan ----------
  const artisanRouter = express.Router({ mergeParams: true });
  artisanRouter.use((req, res, next) => {
    const a = service.q.artisanByToken.get(req.params.token);
    if (!a) return res.status(404).send(views.simpleMessage('Lien invalide', 'Cet espace n\'existe pas ou a été désactivé.'));
    req.artisan = a;
    req.base = `/a/${a.token}`;
    next();
  });
  artisanRouter.get('/', (req, res) => {
    const a = req.artisan;
    res.send(views.artisanPage({
      artisan: a, base: req.base,
      leads: db.prepare('SELECT * FROM leads WHERE artisan_id = ? ORDER BY created_at DESC LIMIT 50').all(a.id),
      quotes: db.prepare(`SELECT * FROM quotes WHERE artisan_id = ? ORDER BY
        CASE status WHEN 'interesse' THEN 0 WHEN 'question' THEN 0 WHEN 'en_attente' THEN 1 ELSE 2 END, sent_at DESC LIMIT 80`).all(a.id),
      reviews: db.prepare('SELECT * FROM reviews WHERE artisan_id = ? ORDER BY created_at DESC LIMIT 50').all(a.id),
      st: service.currentMonthStats(a.id),
      ok: req.query.ok, error: req.query.err
    }));
  });
  artisanRouter.post('/devis', (req, res) => {
    try {
      const qt = service.createQuote(req.artisan, req.body);
      redirect(res, `${req.base}#devis`, { ok: `Devis de ${qt.client_name} ajouté : première relance dans 3 jours s'il ne répond pas.` });
    } catch (e) {
      if (e instanceof UserError) return redirect(res, `${req.base}#devis`, { err: e.message });
      throw e;
    }
  });
  artisanRouter.post('/devis/:id/statut', (req, res) => {
    service.setQuoteStatus(req.artisan, Number(req.params.id), req.body.status);
    redirect(res, `${req.base}#devis`, { ok: 'Devis mis à jour.' });
  });
  artisanRouter.post('/avis', handle(async (req, res) => {
    try {
      const r = await service.createReview(req.artisan, req.body);
      const sentNow = r.status === 'envoye';
      redirect(res, `${req.base}#avis`, { ok: sentNow ? `Demande d'avis envoyée à ${r.client_name}.` : `Demande d'avis pour ${r.client_name} programmée (envoi lundi-samedi, 9 h - 19 h 30).` });
    } catch (e) {
      if (e instanceof UserError) return redirect(res, `${req.base}#avis`, { err: e.message });
      throw e;
    }
  }));
  artisanRouter.post('/demandes/:id/traite', (req, res) => {
    service.markLeadHandled(req.artisan, Number(req.params.id));
    redirect(res, `${req.base}#demandes`, { ok: 'Demande marquée comme traitée.' });
  });
  artisanRouter.get('/enregistrement/:id', handle(async (req, res) => {
    const lead = db.prepare('SELECT * FROM leads WHERE id = ? AND artisan_id = ?').get(Number(req.params.id), req.artisan.id);
    if (!lead || !lead.recording_url) return res.status(404).end();
    if (!/^https:\/\/api\.twilio\.com\//.test(lead.recording_url)) return res.status(404).end();
    const auth = Buffer.from(`${config.twilioSid}:${config.twilioToken}`).toString('base64');
    const r = await fetch(`${lead.recording_url}.mp3`, { headers: { Authorization: `Basic ${auth}` } });
    if (!r.ok) return res.status(502).end();
    res.set('Content-Type', 'audio/mpeg');
    res.set('Cache-Control', 'private, max-age=3600');
    res.send(Buffer.from(await r.arrayBuffer()));
  }));
  app.use('/a/:token', artisanRouter);

  // ---------- Administration (toi) ----------
  function adminAuth(req, res, next) {
    if (!config.adminPassword) return res.status(503).send(views.simpleMessage('Administration désactivée', 'Définissez la variable ADMIN_PASSWORD pour activer l\'administration.'));
    const header = req.get('authorization') || '';
    const [, b64] = header.split(' ');
    const pass = b64 ? Buffer.from(b64, 'base64').toString().split(':').slice(1).join(':') : '';
    const a = Buffer.from(crypto.createHash('sha256').update(pass).digest('hex'));
    const b = Buffer.from(crypto.createHash('sha256').update(config.adminPassword).digest('hex'));
    if (crypto.timingSafeEqual(a, b)) return next();
    res.set('WWW-Authenticate', 'Basic realm="Chantier Gagne", charset="UTF-8"');
    res.status(401).send('Mot de passe requis');
  }
  const admin = express.Router();
  admin.use(adminAuth);
  admin.get('/', (req, res) => {
    const artisans = db.prepare('SELECT * FROM artisans ORDER BY active DESC, company').all();
    const statsById = Object.fromEntries(artisans.map((a) => [a.id, service.currentMonthStats(a.id)]));
    res.send(views.adminHome({
      artisans, statsById, config, ok: req.query.ok, error: req.query.err,
      messages: db.prepare('SELECT * FROM messages ORDER BY id DESC LIMIT 40').all()
    }));
  });
  admin.post('/artisans', (req, res) => {
    try {
      const a = service.saveArtisan(req.body);
      redirect(res, `/admin/artisans/${a.id}`, { ok: 'Artisan créé. Envoyez-lui le lien de son espace.' });
    } catch (e) {
      if (e instanceof UserError) return redirect(res, '/admin', { err: e.message });
      throw e;
    }
  });
  admin.get('/artisans/:id', (req, res) => {
    const a = service.q.artisanById.get(Number(req.params.id));
    if (!a) return redirect(res, '/admin', { err: 'Artisan introuvable.' });
    res.send(views.adminArtisan({ artisan: a, config, ok: req.query.ok, error: req.query.err }));
  });
  admin.post('/artisans/:id', (req, res) => {
    const id = Number(req.params.id);
    try {
      service.saveArtisan(req.body, id);
      redirect(res, `/admin/artisans/${id}`, { ok: 'Réglages enregistrés.' });
    } catch (e) {
      if (e instanceof UserError) return redirect(res, `/admin/artisans/${id}`, { err: e.message });
      throw e;
    }
  });
  admin.post('/artisans/:id/simuler-appel', handle(async (req, res) => {
    const a = service.q.artisanById.get(Number(req.params.id));
    if (!a) return redirect(res, '/admin', { err: 'Artisan introuvable.' });
    const from = normalizePhone(req.body.from);
    if (!from) return redirect(res, `/admin/artisans/${a.id}`, { err: 'Numéro invalide.' });
    await service.missedCall({ artisan: a, from: '+' + from, callSid: `TEST-${Date.now()}` });
    redirect(res, `/admin/artisans/${a.id}`, { ok: config.dryRun ? 'Appel simulé. Le SMS (mode test) apparaît dans « Derniers SMS » de l\'accueil admin.' : 'Appel simulé : le SMS est parti.' });
  }));
  admin.post('/artisans/:id/nouveau-lien', (req, res) => {
    const id = Number(req.params.id);
    const { token } = require('./util');
    db.prepare('UPDATE artisans SET token = ? WHERE id = ?').run(token(28), id);
    redirect(res, `/admin/artisans/${id}`, { ok: 'Nouveau lien créé : l\'ancien ne fonctionne plus. Envoyez le nouveau à l\'artisan.' });
  });
  admin.post('/artisans/:id/supprimer', (req, res) => {
    const id = Number(req.params.id);
    if (req.body.confirm !== 'SUPPRIMER') return redirect(res, `/admin/artisans/${id}`, { err: 'Tapez SUPPRIMER pour confirmer.' });
    db.prepare('DELETE FROM artisans WHERE id = ?').run(id);
    redirect(res, '/admin', { ok: 'Artisan et données supprimés.' });
  });
  admin.post('/taches', handle(async (req, res) => {
    const out = await service.runJobs(new Date());
    redirect(res, '/admin', { ok: `Envois programmés lancés : ${out ? out.relances + ' relance(s), ' + out.reviews + ' avis' : 'déjà en cours'}.` });
  }));
  admin.get('/export', (req, res) => {
    const dump = {};
    for (const t of ['artisans', 'leads', 'quotes', 'reviews', 'messages', 'meta']) dump[t] = db.prepare(`SELECT * FROM ${t}`).all();
    res.set('Content-Disposition', `attachment; filename="chantier-gagne-${new Date().toISOString().slice(0, 10)}.json"`);
    res.json(dump);
  });
  app.use('/admin', admin);

  app.use((req, res) => res.status(404).send(views.simpleMessage('Page introuvable', 'Vérifiez le lien.')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    log.error('[erreur]', err);
    res.status(500).send(views.simpleMessage('Erreur', 'Une erreur est survenue. Réessayez dans un instant.'));
  });
  return app;
}

function start() {
  const config = loadConfig();
  const db = open(config.dataDir);
  const notifier = createNotifier({ db, config });
  const service = createService({ db, config, notifier });
  const app = createApp({ config, db, notifier, service });
  app.listen(config.port, () => {
    console.log(`Chantier Gagné en ligne sur le port ${config.port} — ${config.appUrl} — mode ${config.dryRun ? 'TEST (aucun envoi réel)' : 'RÉEL'}`);
    if (!config.adminPassword) console.warn('ATTENTION : ADMIN_PASSWORD non défini, administration désactivée.');
    if (!config.dryRun && !config.twilioToken) console.warn('ATTENTION : TWILIO_AUTH_TOKEN manquant, les appels Twilio seront refusés.');
  });
  // Envois programmés : toutes les 5 minutes.
  setTimeout(() => service.runJobs(), 15e3);
  setInterval(() => service.runJobs(), 5 * 60e3);
}

if (require.main === module) start();

module.exports = { createApp, loadConfig };
