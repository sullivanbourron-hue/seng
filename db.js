'use strict';
const path = require('path');
const fs = require('fs');
const Database = require('better-sqlite3');

const DEFAULT_MESSAGES = {
  msg_missed: "{prenom} de {entreprise} : je suis sur un chantier. Decrivez votre besoin ici, je vous rappelle vite : {lien}",
  msg_r1: "Bonjour {client}, ici {prenom} de {entreprise}. Avez-vous bien recu notre devis ? Repondre en 1 clic : {lien}",
  msg_r2: "Bonjour {client}, je reviens vers vous pour le devis {entreprise}. Je peux passer en discuter : {lien}",
  msg_r3: "Bonjour {client}, nos plannings se remplissent. On reserve une date pour vos travaux ? {lien}",
  msg_review: "Bonjour {client}, merci pour votre confiance ! Un avis Google aide beaucoup {entreprise} (30 s) : {lien}",
  msg_review2: "Bonjour {client}, petit rappel : votre avis sur {entreprise} nous aiderait beaucoup. Merci ! {lien}",
  greeting: "Bonjour, vous êtes bien chez {entreprise}. Nous sommes sur un chantier. Si vous appelez d'un portable, vous allez recevoir un SMS pour décrire votre besoin. Vous pouvez aussi laisser un message après le bip."
};

function open(dataDir) {
  fs.mkdirSync(dataDir, { recursive: true });
  const db = new Database(path.join(dataDir, 'chantier-gagne.sqlite'));
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');
  db.exec(`
    CREATE TABLE IF NOT EXISTS artisans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token TEXT UNIQUE NOT NULL,
      company TEXT NOT NULL,
      first_name TEXT NOT NULL,
      sender TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      twilio_number TEXT UNIQUE,
      review_url TEXT,
      msg_missed TEXT, msg_r1 TEXT, msg_r2 TEXT, msg_r3 TEXT, msg_review TEXT, msg_review2 TEXT, greeting TEXT,
      notify_sms INTEGER NOT NULL DEFAULT 1,
      notify_email INTEGER NOT NULL DEFAULT 1,
      active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS leads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artisan_id INTEGER NOT NULL REFERENCES artisans(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      caller TEXT,
      call_sid TEXT,
      status TEXT NOT NULL DEFAULT 'nouveau',
      name TEXT, need TEXT, city TEXT, availability TEXT,
      recording_sid TEXT, recording_url TEXT, recording_duration INTEGER,
      sms_sent INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      form_at TEXT,
      handled_at TEXT
    );
    CREATE TABLE IF NOT EXISTS quotes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artisan_id INTEGER NOT NULL REFERENCES artisans(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      client_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      job TEXT,
      amount REAL NOT NULL DEFAULT 0,
      sent_at TEXT NOT NULL,
      relances INTEGER NOT NULL DEFAULT 0,
      last_relance_at TEXT,
      status TEXT NOT NULL DEFAULT 'en_attente',
      answer TEXT,
      answer_note TEXT,
      answered_at TEXT,
      closed_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS reviews (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artisan_id INTEGER NOT NULL REFERENCES artisans(id) ON DELETE CASCADE,
      code TEXT UNIQUE NOT NULL,
      client_name TEXT NOT NULL,
      phone TEXT NOT NULL,
      job TEXT,
      quote_id INTEGER,
      status TEXT NOT NULL DEFAULT 'a_envoyer',
      asked_at TEXT,
      reminded_at TEXT,
      clicked_at TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      artisan_id INTEGER REFERENCES artisans(id) ON DELETE CASCADE,
      to_number TEXT NOT NULL,
      sender TEXT,
      content TEXT NOT NULL,
      kind TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT,
      provider_id TEXT,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT);
    CREATE INDEX IF NOT EXISTS idx_quotes_status ON quotes(status);
    CREATE INDEX IF NOT EXISTS idx_reviews_status ON reviews(status);
    CREATE INDEX IF NOT EXISTS idx_leads_artisan ON leads(artisan_id, created_at);
    CREATE INDEX IF NOT EXISTS idx_messages_artisan ON messages(artisan_id, created_at);
  `);
  return db;
}

/** Message de l'artisan, ou le message par défaut s'il n'en a pas défini. */
function msg(artisan, key) {
  return (artisan && artisan[key] && String(artisan[key]).trim()) || DEFAULT_MESSAGES[key];
}

module.exports = { open, msg, DEFAULT_MESSAGES };
