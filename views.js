'use strict';
const { esc, prettyPhone, euros, frDate } = require('./util');
const { DEFAULT_MESSAGES } = require('./db');

const CSS = `
:root{--bg:#F2F4F7;--surface:#FFFFFF;--ink:#16202B;--muted:#586676;--line:#D7DDE4;--accent:#1E4EA6;--accent-ink:#FFFFFF;
--signal:#F2B705;--signal-ink:#1A1400;--good:#23824F;--bad:#B9382C;
--display:"Barlow Condensed","Arial Narrow",Arial,sans-serif;--body:"Barlow",system-ui,-apple-system,"Segoe UI",sans-serif}
@media (prefers-color-scheme:dark){:root{--bg:#0F151C;--surface:#17202A;--ink:#E5EBF1;--muted:#95A3B2;--line:#2A3644;
--accent:#6E9BEA;--accent-ink:#0B1220;--signal:#F2C230;--good:#4CC385;--bad:#EC7A6E;color-scheme:dark}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font-family:var(--body);font-size:16px;line-height:1.5;
padding:max(16px,env(safe-area-inset-top)) max(16px,env(safe-area-inset-right)) 48px max(16px,env(safe-area-inset-left))}
.wrap{max-width:860px;margin:0 auto;display:flex;flex-direction:column;gap:18px}
h1,h2,h3{font-family:var(--display);font-weight:700;margin:0;line-height:1.1;text-wrap:balance}
h1{font-size:2rem}h2{font-size:1.4rem}h3{font-size:1rem;text-transform:uppercase;letter-spacing:.06em;color:var(--muted)}
p{margin:0}a{color:var(--accent)}
.tag{display:inline-block;background:var(--signal);color:var(--signal-ink);font-family:var(--display);font-weight:700;text-transform:uppercase;
letter-spacing:.08em;font-size:.78rem;padding:2px 8px}
.muted{color:var(--muted)}.small{font-size:.86rem}
.card{background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:16px;display:flex;flex-direction:column;gap:12px;min-width:0}
form{display:flex;flex-direction:column;gap:12px;margin:0}
.grid2{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}
label{display:flex;flex-direction:column;gap:4px;font-size:.85rem;color:var(--muted);font-weight:500}
label.check{flex-direction:row;align-items:flex-start;gap:8px;color:var(--ink);font-size:.92rem}
input,textarea,select{font:inherit;font-size:16px;color:var(--ink);background:var(--surface);border:1px solid var(--line);border-radius:8px;padding:10px 12px;width:100%;min-width:0}
input[type=checkbox]{width:auto;margin-top:3px}
textarea{min-height:96px;resize:vertical}
input:focus-visible,textarea:focus-visible,select:focus-visible,button:focus-visible,a:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
.btn{font:inherit;font-weight:600;border-radius:8px;padding:11px 16px;cursor:pointer;border:1px solid var(--line);background:var(--surface);color:var(--ink);text-align:center;text-decoration:none;display:inline-block}
.btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
.btn.small{padding:6px 10px;font-size:.85rem}
.btn.danger{color:var(--bad);border-color:var(--bad)}
.actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center}
.stats{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));background:var(--surface);border:1px solid var(--line);border-radius:10px}
.stat{padding:12px 14px;border-left:1px solid var(--line);display:flex;flex-direction:column;gap:2px}
.stat:first-child{border-left:0}
.stat b{font-family:var(--display);font-size:1.7rem;line-height:1;font-variant-numeric:tabular-nums}
.stat span{font-size:.74rem;color:var(--muted);text-transform:uppercase;letter-spacing:.05em}
.list{display:flex;flex-direction:column}
.item{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px 12px;padding:12px 0;border-top:1px solid var(--line)}
.item:first-child{border-top:0;padding-top:0}
.item .main{min-width:0;flex:1 1 260px;display:flex;flex-direction:column;gap:2px}
.pill{display:inline-block;font-size:.76rem;font-weight:600;padding:2px 8px;border-radius:99px;border:1px solid var(--line);color:var(--muted);white-space:nowrap}
.pill.warn{border-color:var(--signal);color:var(--ink);background:color-mix(in srgb,var(--signal) 22%,transparent)}
.pill.ok{border-color:var(--good);color:var(--good)}
.pill.ko{border-color:var(--bad);color:var(--bad)}
.notice{border-left:4px solid var(--good);background:var(--surface);border-radius:8px;padding:12px 14px;border:1px solid var(--line);border-left-width:4px}
.notice.err{border-left-color:var(--bad)}
.tablewrap{overflow-x:auto}
table{border-collapse:collapse;width:100%;font-size:.9rem}
th,td{text-align:left;padding:8px;border-bottom:1px solid var(--line);vertical-align:top}
th{font-size:.74rem;text-transform:uppercase;letter-spacing:.05em;color:var(--muted)}
td.num{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
code,.mono{font-family:ui-monospace,Menlo,monospace;font-size:.85rem;word-break:break-all}
details summary{cursor:pointer;font-weight:600}
nav.tabs{display:flex;gap:6px;flex-wrap:wrap}
nav.tabs a{font-family:var(--display);font-weight:600;font-size:1.05rem;text-decoration:none;color:var(--muted);padding:6px 10px;border-bottom:3px solid transparent}
nav.tabs a:hover{color:var(--ink);border-bottom-color:var(--signal)}
audio{width:100%;max-width:360px}
@media (max-width:600px){.grid2{grid-template-columns:minmax(0,1fr)}.stats{grid-template-columns:repeat(2,minmax(0,1fr))}
.stat:nth-child(3){border-left:0}.stat:nth-child(n+3){border-top:1px solid var(--line)}}
`;

function layout(title, body, { noindex = true } = {}) {
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${noindex ? '<meta name="robots" content="noindex,nofollow">' : ''}
<title>${esc(title)}</title>
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@600;700&family=Barlow:wght@400;500;600&display=swap">
<style>${CSS}</style></head><body><div class="wrap">${body}</div></body></html>`;
}

const flash = (ok, err) => (ok ? `<div class="notice" role="status">${esc(ok)}</div>` : '') + (err ? `<div class="notice err" role="alert">${esc(err)}</div>` : '');

// ---------- Pages publiques (clients des artisans) ----------
function leadForm(artisan, lead, { error, values = {} } = {}) {
  if (lead.form_at) {
    return layout(artisan.company, `<div class="card"><h1>Merci, c'est envoyé</h1>
      <p>${esc(artisan.first_name)} de ${esc(artisan.company)} a bien reçu votre demande et vous rappelle dès que possible.</p></div>`);
  }
  return layout(artisan.company, `
  <div class="card">
    <span class="tag">${esc(artisan.company)}</span>
    <h1>Décrivez votre besoin</h1>
    <p class="muted">${esc(artisan.first_name)} est sur un chantier. Laissez votre demande ici, il vous rappelle dès que possible.</p>
    ${flash(null, error)}
    <form method="post">
      <label>Votre nom<input name="name" required maxlength="80" autocomplete="name" value="${esc(values.name)}"></label>
      <label>Votre besoin<textarea name="need" required maxlength="1000" placeholder="Ex. : fuite sous l'évier, chaudière en panne, devis salle de bain…">${esc(values.need)}</textarea></label>
      <div class="grid2">
        <label>Ville<input name="city" maxlength="80" autocomplete="address-level2" value="${esc(values.city)}"></label>
        <label>Quand êtes-vous disponible ?<input name="availability" maxlength="120" placeholder="Ex. : en semaine après 17 h" value="${esc(values.availability)}"></label>
      </div>
      <label class="check"><input type="checkbox" name="consent" required> J'accepte que ces informations soient transmises à ${esc(artisan.company)} pour traiter ma demande.</label>
      <button class="btn primary" type="submit">Envoyer ma demande</button>
    </form>
    <p class="small muted">Vos données servent uniquement à traiter votre demande et sont supprimées au bout de 24 mois.</p>
  </div>`);
}

function quoteAnswer(artisan, quote, { done, error } = {}) {
  if (done || quote.answered_at) {
    const txt = quote.answer === 'refuse'
      ? 'Merci pour votre réponse. Vous ne recevrez plus de relance pour ce devis.'
      : `Merci ! ${esc(artisan.first_name)} vous rappelle très vite.`;
    return layout(artisan.company, `<div class="card"><span class="tag">${esc(artisan.company)}</span><h1>Réponse enregistrée</h1><p>${txt}</p></div>`);
  }
  return layout(artisan.company, `
  <div class="card">
    <span class="tag">${esc(artisan.company)}</span>
    <h1>Votre devis${quote.job ? ' : ' + esc(quote.job) : ''}</h1>
    <p class="muted">Bonjour ${esc(quote.client_name)}, où en êtes-vous ? Une réponse en un clic suffit.</p>
    ${flash(null, error)}
    <form method="post">
      <label>Un message pour ${esc(artisan.first_name)} (facultatif)<textarea name="note" maxlength="500" placeholder="Ex. : je préfère être rappelé le matin"></textarea></label>
      <div class="actions">
        <button class="btn primary" name="answer" value="interesse">Je suis intéressé, rappelez-moi</button>
        <button class="btn" name="answer" value="question">J'ai une question</button>
        <button class="btn" name="answer" value="refuse">Non merci</button>
      </div>
    </form>
    <p class="small muted">Si vous répondez « Non merci », vous ne recevrez plus de message pour ce devis.</p>
  </div>`);
}

function simpleMessage(title, text) {
  return layout(title, `<div class="card"><h1>${esc(title)}</h1><p>${esc(text)}</p></div>`);
}

// ---------- Espace artisan ----------
const QUOTE_STATUS = {
  en_attente: ['warn', (q) => q.relances ? `Relance ${q.relances}/3 envoyée` : 'En attente'],
  interesse: ['ok', () => 'Intéressé : à rappeler'],
  question: ['warn', () => 'Question : à rappeler'],
  refuse: ['ko', () => 'Refusé'],
  signe: ['ok', () => 'Signé'],
  perdu: ['ko', () => 'Perdu'],
  stoppe: ['', () => 'Relances arrêtées'],
  sans_suite: ['', () => 'Sans suite']
};

function artisanPage({ artisan, base, leads, quotes, reviews, st, ok, error }) {
  const statsHtml = `<div class="stats">
    <div class="stat"><b>${st.calls}</b><span>Appels manqués</span></div>
    <div class="stat"><b>${st.relances}</b><span>Relances envoyées</span></div>
    <div class="stat"><b>${st.signed}</b><span>Signés après relance</span></div>
    <div class="stat"><b>${st.reviewsAsked}</b><span>Avis demandés</span></div></div>`;

  const leadItems = leads.length ? leads.map((l) => {
    const phone = l.caller ? `<a href="tel:+${esc(l.caller)}">${esc(prettyPhone(l.caller))}</a>` : 'Numéro masqué';
    const status = l.status === 'traite' ? '<span class="pill ok">Traité</span>'
      : l.form_at ? '<span class="pill warn">Demande reçue</span>'
        : l.recording_url ? '<span class="pill warn">Message vocal</span>'
          : '<span class="pill">Appel manqué</span>';
    return `<div class="item"><div class="main">
      <strong>${esc(l.name || 'Appel manqué')} · ${phone}</strong>
      ${l.need ? `<span>${esc(l.need)}</span>` : ''}
      ${l.city || l.availability ? `<span class="small muted">${esc([l.city, l.availability].filter(Boolean).join(' · '))}</span>` : ''}
      ${l.recording_url ? `<audio controls preload="none" src="${base}/enregistrement/${l.id}"></audio>` : ''}
      <span class="small muted">${frDate(l.created_at)}${!l.sms_sent && l.caller ? ' · fixe, pas de SMS possible' : ''}</span>
      </div><div class="actions">${status}
      ${l.status !== 'traite' ? `<form method="post" action="${base}/demandes/${l.id}/traite"><button class="btn small">Marquer traité</button></form>` : ''}
      </div></div>`;
  }).join('') : '<p class="muted">Aucun appel manqué pour l\'instant. Ils apparaîtront ici automatiquement.</p>';

  const quoteItems = quotes.length ? quotes.map((q) => {
    const [cls, label] = QUOTE_STATUS[q.status] || ['', () => q.status];
    const open = ['en_attente', 'interesse', 'question'].includes(q.status);
    return `<div class="item"><div class="main">
      <strong>${esc(q.client_name)} · ${euros(q.amount)}</strong>
      <span>${esc(q.job || '')}</span>
      <span class="small muted">Envoyé le ${frDate(q.sent_at).split(' ')[0]} · <a href="tel:+${esc(q.phone)}">${esc(prettyPhone(q.phone))}</a>${q.answer_note ? ' · « ' + esc(q.answer_note) + ' »' : ''}</span>
      </div><div class="actions"><span class="pill ${cls}">${esc(label(q))}</span>
      ${open ? `<form method="post" action="${base}/devis/${q.id}/statut"><input type="hidden" name="status" value="signe"><button class="btn small">Signé</button></form>
      <form method="post" action="${base}/devis/${q.id}/statut"><input type="hidden" name="status" value="perdu"><button class="btn small">Perdu</button></form>` : ''}
      ${q.status === 'en_attente' ? `<form method="post" action="${base}/devis/${q.id}/statut"><input type="hidden" name="status" value="stoppe"><button class="btn small">Stop relances</button></form>` : ''}
      ${q.status === 'signe' && !reviews.some((r) => r.quote_id === q.id) ? `<form method="post" action="${base}/avis"><input type="hidden" name="quote_id" value="${q.id}"><input type="hidden" name="client_name" value="${esc(q.client_name)}"><input type="hidden" name="phone" value="${esc(q.phone)}"><input type="hidden" name="job" value="${esc(q.job || '')}"><button class="btn small primary">Chantier terminé : demander un avis</button></form>` : ''}
      </div></div>`;
  }).join('') : '<p class="muted">Ajoutez vos devis envoyés : les relances partiront toutes seules à J+3, J+7 et J+15.</p>';

  const reviewItems = reviews.length ? reviews.map((r) => {
    const s = r.clicked_at ? '<span class="pill ok">Lien ouvert</span>'
      : r.status === 'envoye' ? `<span class="pill warn">${r.reminded_at ? 'Rappel envoyé' : 'Demande envoyée'}</span>`
        : '<span class="pill">En attente d\'envoi</span>';
    return `<div class="item"><div class="main"><strong>${esc(r.client_name)}</strong><span class="small muted">${esc(r.job || '')} · ${frDate(r.created_at)}</span></div><div class="actions">${s}</div></div>`;
  }).join('') : '<p class="muted">Aucune demande d\'avis pour l\'instant.</p>';

  const today = new Date().toISOString().slice(0, 10);
  return layout(`${artisan.company} · Chantier Gagné`, `
  <div class="actions" style="justify-content:space-between">
    <div><span class="tag">Chantier Gagné</span><h1>${esc(artisan.company)}</h1></div>
  </div>
  ${flash(ok, error)}
  <h3>Ce mois-ci (${esc(st.label)})</h3>
  ${statsHtml}
  <nav class="tabs"><a href="#demandes">Demandes</a><a href="#devis">Devis</a><a href="#avis">Avis</a></nav>

  <section class="card" id="demandes"><h2>Appels manqués et demandes</h2><div class="list">${leadItems}</div></section>

  <section class="card" id="devis"><h2>Mes devis</h2>
    <details ${quotes.length ? '' : 'open'}><summary>Ajouter un devis envoyé</summary>
    <form method="post" action="${base}/devis" style="margin-top:12px">
      <div class="grid2">
        <label>Nom du client<input name="client_name" required maxlength="80" placeholder="Ex. : Mme Dubois"></label>
        <label>Portable du client<input name="phone" required inputmode="tel" placeholder="06 12 34 56 78"></label>
        <label>Travaux<input name="job" maxlength="120" placeholder="Ex. : salle de bain"></label>
        <label>Montant TTC (€)<input name="amount" inputmode="decimal" placeholder="3500"></label>
        <label>Date d'envoi du devis<input name="sent_on" type="date" value="${today}" max="${today}"></label>
      </div>
      <button class="btn primary" type="submit">Ajouter : relances automatiques</button>
    </form></details>
    <div class="list">${quoteItems}</div></section>

  <section class="card" id="avis"><h2>Avis Google</h2>
    ${artisan.review_url ? '' : '<p class="notice err">Le lien d\'avis Google n\'est pas encore configuré. Demandez-le à votre installateur.</p>'}
    <details><summary>Chantier terminé : demander un avis</summary>
    <form method="post" action="${base}/avis" style="margin-top:12px">
      <div class="grid2">
        <label>Nom du client<input name="client_name" required maxlength="80"></label>
        <label>Portable du client<input name="phone" required inputmode="tel" placeholder="06 12 34 56 78"></label>
        <label>Travaux<input name="job" maxlength="120"></label>
      </div>
      <button class="btn primary" type="submit">Envoyer la demande d'avis</button>
    </form></details>
    <div class="list">${reviewItems}</div></section>

  <p class="small muted">Gardez ce lien pour vous : il donne accès à votre espace. Les SMS non urgents partent du lundi au samedi, de 9 h à 19 h 30.</p>
  `);
}

// ---------- Administration ----------
function artisanForm(a = {}, action) {
  const v = (k) => esc(a[k] == null ? '' : a[k]);
  const ta = (k, label) => `<label>${label}<textarea name="${k}" placeholder="${esc(DEFAULT_MESSAGES[k])}">${v(k)}</textarea></label>`;
  return `<form method="post" action="${action}">
    <div class="grid2">
      <label>Nom de l'entreprise<input name="company" required value="${v('company')}"></label>
      <label>Prénom de l'artisan<input name="first_name" required value="${v('first_name')}"></label>
      <label>Nom d'expéditeur SMS (3 à 11 lettres)<input name="sender" maxlength="11" value="${v('sender')}" placeholder="PLOMBMARTIN"></label>
      <label>Portable de l'artisan (alertes)<input name="phone" inputmode="tel" value="${a.phone ? esc(prettyPhone(a.phone)) : ''}"></label>
      <label>Email de l'artisan<input name="email" type="email" value="${v('email')}"></label>
      <label>Numéro Twilio attribué<input name="twilio_number" inputmode="tel" value="${a.twilio_number ? esc('+' + a.twilio_number) : ''}" placeholder="+339…"></label>
    </div>
    <label>Lien d'avis Google<input name="review_url" value="${v('review_url')}" placeholder="https://g.page/r/…/review"></label>
    <label class="check"><input type="checkbox" name="notify_sms" ${a.notify_sms === 0 ? '' : 'checked'}> Prévenir l'artisan par SMS</label>
    <label class="check"><input type="checkbox" name="notify_email" ${a.notify_email === 0 ? '' : 'checked'}> Prévenir l'artisan par email</label>
    ${a.id ? `<label class="check"><input type="checkbox" name="active" ${a.active ? 'checked' : ''}> Compte actif</label>` : ''}
    <details><summary>Personnaliser les messages (laisser vide = message par défaut)</summary>
      <p class="small muted" style="margin:8px 0">Variables : {entreprise} {prenom} {client} {lien}. Restez sous 160 caractères avec le lien pour payer un seul SMS.</p>
      ${ta('greeting', 'Message vocal d\'accueil (lu au téléphone)')}
      ${ta('msg_missed', 'SMS après appel manqué')}
      ${ta('msg_r1', 'Relance 1 (J+3)')}${ta('msg_r2', 'Relance 2 (J+7)')}${ta('msg_r3', 'Relance 3 (J+15)')}
      ${ta('msg_review', 'Demande d\'avis')}${ta('msg_review2', 'Rappel d\'avis (J+3)')}
    </details>
    <button class="btn primary" type="submit">${a.id ? 'Enregistrer' : 'Créer l\'artisan'}</button>
  </form>`;
}

function adminHome({ artisans, messages, config, ok, error, statsById }) {
  const rows = artisans.map((a) => {
    const st = statsById[a.id];
    return `<tr><td><strong>${esc(a.company)}</strong><br><span class="small muted">${a.active ? 'Actif' : 'Inactif'} · ${esc(a.sender)}</span></td>
      <td>${a.twilio_number ? esc('+' + a.twilio_number) : '<span class="pill ko">Aucun</span>'}</td>
      <td class="num">${st.calls}</td><td class="num">${st.relances}</td><td class="num">${st.signed}</td><td class="num">${st.reviewsAsked}</td>
      <td><a href="/admin/artisans/${a.id}">Gérer</a></td></tr>`;
  }).join('');
  const msgs = messages.map((m) => `<tr><td class="small">${frDate(m.created_at)}</td><td class="small">${esc(m.kind)}</td>
    <td class="small">${esc(m.sender)} → ${esc(prettyPhone(m.to_number))}</td><td class="small">${esc(m.content)}</td>
    <td><span class="pill ${m.status === 'envoye' ? 'ok' : m.status === 'erreur' ? 'ko' : 'warn'}">${esc(m.status)}</span>${m.error ? `<br><span class="small">${esc(m.error)}</span>` : ''}</td></tr>`).join('');
  return layout('Administration · Chantier Gagné', `
  <div><span class="tag">Administration</span><h1>Chantier Gagné</h1></div>
  ${config.dryRun ? '<div class="notice err"><strong>Mode test actif :</strong> aucun SMS ni email n\'est réellement envoyé. Ils sont seulement listés en bas de cette page. Mettez DRY_RUN=0 et la clé Brevo pour passer en réel.</div>' : ''}
  ${flash(ok, error)}
  <section class="card"><h2>Artisans</h2>
    <p class="small muted">Chiffres du mois en cours : appels manqués, relances, devis signés après relance, avis demandés.</p>
    <div class="tablewrap"><table><thead><tr><th>Entreprise</th><th>Numéro Twilio</th><th>Appels</th><th>Relances</th><th>Signés</th><th>Avis</th><th></th></tr></thead>
    <tbody>${rows || '<tr><td colspan="7" class="muted">Aucun artisan. Créez le premier ci-dessous (commencez par vous-même pour tester).</td></tr>'}</tbody></table></div>
  </section>
  <section class="card"><h2>Ajouter un artisan</h2>${artisanForm({}, '/admin/artisans')}</section>
  <section class="card"><h2>Derniers SMS</h2>
    <div class="tablewrap"><table><thead><tr><th>Date</th><th>Type</th><th>De → à</th><th>Texte</th><th>Statut</th></tr></thead>
    <tbody>${msgs || '<tr><td colspan="5" class="muted">Aucun SMS pour l\'instant.</td></tr>'}</tbody></table></div>
  </section>
  <section class="card"><h2>Réglages techniques</h2>
    <p>Webhook à coller dans Twilio (« A call comes in ») : <code>${esc(config.appUrl)}/twilio/voice</code></p>
    <p><a class="btn" href="/admin/export">Télécharger une sauvegarde (JSON)</a></p>
  </section>`);
}

function adminArtisan({ artisan, config, ok, error }) {
  const space = `${config.appUrl}/a/${artisan.token}`;
  return layout(`${artisan.company} · Administration`, `
  <p><a href="/admin">← Tous les artisans</a></p>
  <div><span class="tag">Artisan</span><h1>${esc(artisan.company)}</h1></div>
  ${flash(ok, error)}
  <section class="card"><h2>Espace de l'artisan</h2>
    <p>Envoyez ce lien à l'artisan et ajoutez-le à l'écran d'accueil de son téléphone :</p>
    <p><code>${esc(space)}</code></p>
    <div class="actions"><a class="btn" href="${esc(space)}" target="_blank" rel="noopener">Ouvrir l'espace</a>
    <form method="post" action="/admin/artisans/${artisan.id}/nouveau-lien"><button class="btn" type="submit">Changer le lien (si partagé par erreur)</button></form></div>
  </section>
  <section class="card"><h2>Tester sans téléphone</h2>
    <p class="small muted">Simule un appel manqué venant du numéro indiqué. En mode test, rien n'est envoyé ; en mode réel, le SMS part vraiment.</p>
    <form method="post" action="/admin/artisans/${artisan.id}/simuler-appel" class="actions">
      <input name="from" inputmode="tel" placeholder="Votre portable : 06…" required style="max-width:240px">
      <button class="btn primary" type="submit">Simuler un appel manqué</button>
    </form>
    <form method="post" action="/admin/taches" class="actions"><button class="btn" type="submit">Lancer maintenant les envois programmés</button></form>
  </section>
  <section class="card"><h2>Réglages</h2>${artisanForm(artisan, `/admin/artisans/${artisan.id}`)}</section>
  <section class="card"><h2>Supprimer</h2>
    <p class="small muted">Supprime l'artisan et toutes ses données (demandes, devis, avis, SMS). Irréversible.</p>
    <form method="post" action="/admin/artisans/${artisan.id}/supprimer" class="actions">
      <input name="confirm" placeholder="Tapez SUPPRIMER" style="max-width:220px">
      <button class="btn danger" type="submit">Supprimer définitivement</button>
    </form>
  </section>`);
}

module.exports = { layout, leadForm, quoteAnswer, simpleMessage, artisanPage, adminHome, adminArtisan };
