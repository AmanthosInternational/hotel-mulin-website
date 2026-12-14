// Gemeinsame Testumgebung fuer js/zahlung.js: kleines DOM, gestellte Uhr, Speicher und
// fetch-Rekorder. Kein Testlauf, nur Hilfen. In allen drei Website-Repos byte-gleich.
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

export const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
export const quelle = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');
export const LINK = 'https://eu.adyen.link/PLTESTMOCK';
export const API = 'https://api.example.test';
export const MINUTE = 60000;
export const START = Date.UTC(2027, 0, 11, 10, 0, 30);
export const DATEN = { res: 'TEST-0001-1', buchung: 'TEST-0001', haus: 'TEST', link: LINK, betrag: 472.8, waehrung: 'CHF' };

export const ruhe = async () => { for (let i = 0; i < 4; i += 1) await new Promise((r) => setImmediate(r)); };

// Nachsichtiger Knoten: genug fuer das Modul und fuer booking.js.
export class Knoten {
  constructor(tag, doc) {
    this.tagName = String(tag).toUpperCase(); this.doc = doc; this.kinder = []; this.attr = {}; this.hoerer = {};
    this.parentNode = null; this.style = {}; this.dataset = {}; this.value = ''; this.disabled = false;
    this.className = ''; this.text = ''; this.html = ''; this.options = [];
    const klassen = new Set();
    this.classList = {
      add: (...k) => k.forEach((x) => klassen.add(x)), remove: (...k) => k.forEach((x) => klassen.delete(x)),
      toggle: (k) => (klassen.has(k) ? klassen.delete(k) : klassen.add(k)), contains: (k) => klassen.has(k),
    };
  }
  get firstChild() { return this.kinder[0] || null; }
  get children() { return this.kinder; }
  get textContent() { return this.text + this.kinder.map((k) => k.textContent).join(''); }
  set textContent(v) { this.kinder = []; this.html = ''; this.text = String(v); }
  get innerHTML() { return this.html || this.text; }
  set innerHTML(v) {
    this.kinder = []; this.text = ''; this.html = String(v);
    for (const m of this.html.matchAll(/id="([^"]+)"/g)) this.doc.ids.delete(m[1]);
  }
  appendChild(k) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = this; this.kinder.push(k); return k; }
  insertBefore(k) { return this.appendChild(k); }
  removeChild(k) { this.kinder = this.kinder.filter((x) => x !== k); k.parentNode = null; return k; }
  remove() { if (this.parentNode) this.parentNode.removeChild(this); }
  setAttribute(n, v) { this.attr[n] = String(v); }
  getAttribute(n) { return n in this.attr ? this.attr[n] : null; }
  hasAttribute(n) { return n in this.attr; }
  removeAttribute(n) { delete this.attr[n]; }
  addEventListener(t, f) { (this.hoerer[t] = this.hoerer[t] || []).push(f); }
  removeEventListener() {}
  focus() { this.doc.activeElement = this; }
  scrollIntoView() {}
  getBoundingClientRect() { return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 }; }
  contains(k) { return k === this || this.kinder.some((x) => x.contains(k)); }
  closest() { return null; }
  querySelector() { return new Knoten('div', this.doc); }
  querySelectorAll(wahl) {
    const tags = String(wahl).split(',').map((s) => s.trim().toUpperCase());
    return this.alle((k) => tags.includes(k.tagName));
  }
  alle(pred, out = []) { for (const k of this.kinder) { if (pred(k)) out.push(k); k.alle(pred, out); } return out; }
  ausloesen(t, mehr) {
    const ev = { type: t, target: this, defaultPrevented: false, stopPropagation() {}, preventDefault() { this.defaultPrevented = true; }, ...mehr };
    (this.hoerer[t] || []).forEach((f) => f.call(this, ev));
    return ev;
  }
  click() { if (!this.disabled) this.ausloesen('click'); }
}

export function speicher(gesperrt = false) {
  const m = new Map();
  const pruef = () => { if (gesperrt) throw new Error('SecurityError'); };
  return {
    m,
    getItem: (k) => { pruef(); return m.has(k) ? m.get(k) : null; },
    setItem: (k, v) => { pruef(); m.set(k, String(v)); },
    removeItem: (k) => { pruef(); m.delete(k); },
  };
}

/*
 * Eine geladene Seite. `antwort(pfad, body, nr)` liefert { status, daten }, einen Fehler
 * ('bricht') oder 'offen' (haengt). `lager` und `uhr` lassen sich zwischen Seiten teilen.
 */
export function seite({ suche = '', hash = '', lager = speicher(), uhr = { t: START }, sprache = 'de', antwort = () => ({ status: 200, daten: { paid: false } }) } = {}) {
  const doc = {
    ids: new Map(), hoerer: {}, readyState: 'complete', cookie: '',
    createElement: (t) => new Knoten(t, doc),
    getElementById: (id) => { if (!doc.ids.has(id)) doc.ids.set(id, new Knoten('div', doc)); return doc.ids.get(id); },
    querySelector: () => null, querySelectorAll: () => [],
    addEventListener: (t, f) => { (doc.hoerer[t] = doc.hoerer[t] || []).push(f); },
    removeEventListener() {},
  };
  doc.body = new Knoten('body', doc);
  doc.documentElement = new Knoten('html', doc);
  doc.documentElement.lang = sprache;
  doc.activeElement = doc.body;
  const spur = { posts: [], gets: [], ziele: [], gefangen: [], sitzung: speicher() };
  const timer = [];
  let nr = 0;
  class Uhrzeit extends Date {
    constructor(...a) { if (a.length) super(...a); else super(uhr.t); }
    static now() { return uhr.t; }
  }
  const location = {
    search: suche, pathname: '/', hash, origin: 'https://example.test', hostname: 'example.test', href: 'https://example.test/' + suche + hash,
    assign: (z) => spur.ziele.push(z),
  };
  const fenster = {
    document: doc, location, localStorage: lager, sessionStorage: spur.sitzung, URL, URLSearchParams, Date: Uhrzeit, Intl, JSON, Promise,
    navigator: { language: sprache, userAgent: 'test' }, innerWidth: 1280, hoerer: {},
    history: { replaceState: (a, b, adresse) => { const u = new URL(adresse, 'https://example.test'); location.search = u.search; location.hash = u.hash; } },
    console: { info() {}, log() {}, warn() {}, error: (...a) => spur.gefangen.push(a.map(String).join(' ')) },
    setTimeout: (f, ms) => { nr += 1; timer.push({ nr, f, am: uhr.t + (ms || 0) }); return nr; },
    clearTimeout: (n) => { const i = timer.findIndex((x) => x.nr === n); if (i >= 0) timer.splice(i, 1); },
    setInterval: () => 0, clearInterval() {}, requestAnimationFrame: (f) => f(),
    addEventListener: (t, f) => { (fenster.hoerer[t] = fenster.hoerer[t] || []).push(f); }, removeEventListener() {},
    open: () => { throw new Error('window.open ist nicht erlaubt'); },
    fetch: (url, init) => {
      const post = init && init.method === 'POST';
      const eintrag = { url, t: uhr.t, body: post ? JSON.parse(init.body) : null };
      (post ? spur.posts : spur.gets).push(eintrag);
      const a = antwort(new URL(url, 'https://example.test').pathname, eintrag.body, spur.posts.length);
      if (a === 'bricht') return Promise.reject(new TypeError('Failed to fetch'));
      if (a === 'offen') return new Promise(() => {});
      return Promise.resolve({ ok: a.status < 400, status: a.status, json: () => Promise.resolve(structuredClone(a.daten)) });
    },
  };
  fenster.window = fenster;
  fenster.self = fenster;
  vm.createContext(fenster);
  const s = {
    fenster, doc, spur, lager, uhr, location,
    laden(...pfade) { pfade.forEach((p) => vm.runInContext(quelle(p), fenster, { filename: p })); return s; },
    get modul() { return fenster.amZahlung; },
    get dialog() { return doc.body.kinder.find((k) => k.className === 'amz-grund') || null; },
    get ansicht() { return s.dialog ? s.dialog.getAttribute('data-ansicht') : null; },
    get gemerkt() { const z = lager.m.get('amZahlung.v1'); return z ? JSON.parse(z) : null; },
    get zahlungsfragen() { return spur.posts.filter((p) => p.url.endsWith('/api/check-payment')); },
    knopf(text) { return s.dialog && s.dialog.alle((k) => k.tagName === 'BUTTON' && (k.textContent === text || k.className === text))[0]; },
    async vor(ms) {
      const ende = uhr.t + ms;
      for (;;) {
        await ruhe();
        const naechster = timer.filter((x) => x.am <= ende).sort((a, b) => a.am - b.am)[0];
        if (!naechster) break;
        timer.splice(timer.indexOf(naechster), 1);
        uhr.t = Math.max(uhr.t, naechster.am);
        naechster.f();
      }
      uhr.t = ende;
      await ruhe();
    },
    async zurueckAusSpeicher() { fenster.hoerer.pageshow.forEach((f) => f({ persisted: true })); await ruhe(); },
  };
  return s;
}

// Modul geladen und eingerichtet, Haken werden aufgezeichnet.
export function eingerichtet(opts = {}) {
  const s = seite(opts).laden('js/zahlung.js');
  s.ereignisse = [];
  s.resets = 0;
  s.modul.einrichten({
    api: API,
    ereignis: (name, daten) => {
      s.ereignisse.push({ name, daten: { ...daten }, gemerkt: s.gemerkt });
      if (opts.hakenWirft) throw new Error('Messung kaputt');
    },
    zurueck: () => { s.resets += 1; },
  });
  return s;
}

// Seite 1 bucht und geht zur Zahlung, Seite 2 ist derselbe Browser nach `nachMin` Minuten.
export async function rueckkehr({ nachMin = 3, suche = '?payment=return', ...opts } = {}) {
  const erste = eingerichtet();
  erste.modul.starten(DATEN);
  erste.uhr.t += nachMin * MINUTE;
  const s = eingerichtet({ lager: erste.lager, uhr: erste.uhr, suche, ...opts });
  await ruhe();
  return s;
}
