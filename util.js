'use strict';
const crypto = require('crypto');

const TZ = 'Europe/Paris';

/** Jeton aléatoire lisible (pour liens). */
function token(len = 24) {
  const alphabet = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.randomBytes(len);
  let out = '';
  for (let i = 0; i < len; i++) out += alphabet[bytes[i] % alphabet.length];
  return out;
}

/** Échappe le HTML. */
function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

/**
 * Normalise un numéro français vers le format international sans "+" (ex. 33612345678).
 * Retourne null si le numéro n'est pas exploitable.
 */
function normalizePhone(raw) {
  if (!raw) return null;
  let s = String(raw).replace(/[^\d+]/g, '');
  if (s.startsWith('+')) s = s.slice(1);
  else if (s.startsWith('0033')) s = s.slice(2);
  else if (s.startsWith('0') && s.length === 10) s = '33' + s.slice(1);
  if (!/^\d{8,15}$/.test(s)) return null;
  return s;
}

/** Vrai si le numéro est un mobile français (peut recevoir des SMS). */
function isFrenchMobile(intl) {
  return /^33[67]\d{8}$/.test(intl || '');
}

/** Affichage "06 12 34 56 78". */
function prettyPhone(intl) {
  if (!intl) return '';
  if (/^33\d{9}$/.test(intl)) {
    const n = '0' + intl.slice(2);
    return n.replace(/(\d{2})(?=\d)/g, '$1 ');
  }
  return '+' + intl;
}

/**
 * Rend un texte compatible avec l'alphabet SMS standard (GSM 7 bits) :
 * évite le passage en Unicode, qui réduit un SMS de 160 à 70 caractères.
 */
function gsm(text) {
  const map = {
    'â': 'a', 'ä': 'a', 'ê': 'e', 'ë': 'e', 'î': 'i', 'ï': 'i', 'ô': 'o', 'ö': 'o', 'û': 'u', 'ü': 'u',
    'ç': 'c', 'Ç': 'C', 'Â': 'A', 'Ê': 'E', 'Î': 'I', 'Ô': 'O', 'Û': 'U', 'È': 'E', 'À': 'A', 'Ù': 'U',
    'œ': 'oe', 'Œ': 'OE', 'æ': 'ae', '’': "'", '‘': "'", '«': '"', '»': '"', '“': '"', '”': '"',
    '–': '-', '—': '-', '…': '...', '\u00a0': ' ', '\u202f': ' ', '€': 'EUR'
  };
  return String(text).replace(/[^\x20-\x7E\n\r]/g, (c) => {
    if (map[c] !== undefined) return map[c];
    if ('éèàùìòÉÄÖÜäöüñÑß'.includes(c)) return c; // présents dans l'alphabet GSM
    return c.normalize('NFD').replace(/[\u0300-\u036f]/g, '') || '';
  });
}

/** Nom d'expéditeur SMS : 3 à 11 caractères, lettres et chiffres, au moins une lettre. */
function senderName(raw) {
  const s = String(raw || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Za-z0-9]/g, '').toUpperCase().slice(0, 11);
  if (s.length < 3 || !/[A-Z]/.test(s)) return null;
  return s;
}

/** Composantes de date à l'heure de Paris. */
function parisParts(date) {
  const f = new Intl.DateTimeFormat('fr-FR', {
    timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', weekday: 'short', hour12: false
  });
  const p = Object.fromEntries(f.formatToParts(date).map((x) => [x.type, x.value]));
  const wd = { 'lun.': 1, 'mar.': 2, 'mer.': 3, 'jeu.': 4, 'ven.': 5, 'sam.': 6, 'dim.': 0 }[p.weekday];
  return {
    y: Number(p.year), m: Number(p.month), d: Number(p.day),
    h: Number(p.hour) % 24, min: Number(p.minute), weekday: wd,
    ymd: `${p.year}-${p.month}-${p.day}`
  };
}

/** Jours fériés en France métropolitaine pour une année (dont Pâques, Ascension, Pentecôte). */
function holidays(year) {
  // Algorithme de Meeus pour Pâques
  const a = year % 19, b = Math.floor(year / 100), c = year % 100, d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  const easter = Date.UTC(year, month - 1, day);
  const plus = (n) => new Date(easter + n * 864e5).toISOString().slice(0, 10);
  const pad = (n) => String(n).padStart(2, '0');
  const fixed = [[1, 1], [5, 1], [5, 8], [7, 14], [8, 15], [11, 1], [11, 11], [12, 25]]
    .map(([mo, da]) => `${year}-${pad(mo)}-${pad(da)}`);
  return new Set([...fixed, plus(1), plus(39), plus(50)]);
}

/**
 * Créneau autorisé pour les SMS non urgents (relances, avis, bilans) :
 * du lundi au samedi, 9 h – 19 h 30, hors jours fériés.
 */
function isSendWindow(date) {
  const p = parisParts(date);
  if (p.weekday === 0) return false;
  if (holidays(p.y).has(p.ymd)) return false;
  const minutes = p.h * 60 + p.min;
  return minutes >= 9 * 60 && minutes <= 19 * 60 + 30;
}

function euros(n) {
  return Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ') + ' €';
}

function frDate(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleString('fr-FR', {
    timeZone: TZ, day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit'
  });
}

/** Remplace {cle} dans un modèle de message. */
function fill(template, vars) {
  return String(template).replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? String(vars[k]) : m));
}

const DAY = 864e5;

module.exports = {
  TZ, DAY, token, esc, normalizePhone, isFrenchMobile, prettyPhone, gsm, senderName,
  parisParts, holidays, isSendWindow, euros, frDate, fill
};
