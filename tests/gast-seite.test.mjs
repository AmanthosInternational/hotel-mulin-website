// Segment 3 des Bauplans mulin-gaestecode (K4): Seite /gast (gast.html, js/gast-seite.js) und Ziffer 2a der
// Datenschutzerklaerung. Statisch: Kopf der Seite (noindex, no-referrer, eigene CSP, nur eigene Skripte).
// Verhalten: js/gast-texte.js und js/gast-seite.js laufen in einer vm mit DOM-Stub und fetch-Rekorder; jede
// Antwort kommt erst, wenn der Test sie freigibt, nie ein Netzaufruf. Routen, Statuscodes und Zustaende aus
// tests/fixtures/gast-api.json; Adressen nur gast@example.com, Codes zur Laufzeit aus dem Alphabet.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const lies = (p) => readFileSync(join(root, p), 'utf8');
const API = JSON.parse(lies('tests/fixtures/gast-api.json'));
const HTML = lies('gast.html');
const TEXTE_JS = lies('js/gast-texte.js');
const SEITE_JS = lies('js/gast-seite.js');
const [ANMELDEN, BESTAETIGEN, WIDERSPRUCH] = Object.keys(API.routen);
const BASIS = 'https://amanthos-website-api.onrender.com';
const KENNUNG = '00000000-0000-4000-8000-00000000c0de';
const TOKEN = 'synthetisches_token-0123456789abcdef';
const CODE = API.codeform.praefix + API.codeform.alphabet.slice(5, 13);
const EMAIL = 'gast@example.com';

// ---- statisch: Kopf der Seite ---------------------------------------------------

function csp(html) {
  const m = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]*)"/);
  assert.ok(m, 'CSP-Meta fehlt');
  const out = {};
  for (const teil of m[1].split(';')) {
    const w = teil.trim().split(/\s+/).filter(Boolean);
    if (w.length) out[w[0]] = w.slice(1);
  }
  return out;
}

test('Rot zuerst: gast.html traegt noindex, no-referrer und eine eigene CSP ohne fremde Skripte', () => {
  assert.match(HTML, /<meta name="robots" content="noindex[^"]*">/);
  assert.match(HTML, /<meta name="referrer" content="no-referrer">/);
  const c = csp(HTML);
  assert.deepEqual(c['default-src'], ["'none'"]);
  assert.deepEqual(c['script-src'], ["'self'"]);
  assert.deepEqual(c['connect-src'], ["'self'", BASIS]);
  assert.deepEqual(c['form-action'], ["'none'"]);
  assert.ok(!Object.values(c).flat().some((q) => q.includes('unsafe')), 'kein unsafe-*');
});

test('Rot zuerst: gast.html laedt weder js/meta.js noch ein externes oder eingebettetes Skript', () => {
  const skripte = [...HTML.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)];
  const src = skripte.map((m) => (/\bsrc="([^"]+)"/.exec(m[1]) || [])[1]);
  assert.deepEqual(src.map((s) => s && s.replace(/\?.*$/, '')), ['./js/gast-texte.js', './js/gast-seite.js']);
  for (const m of skripte) assert.equal(m[2].trim(), '', 'kein eingebettetes Skript');
  assert.ok(!/meta\.js|consent\.js|plausible|sentry|googletagmanager|facebook/.test(HTML));
  assert.ok(!/<form\b/.test(HTML), 'Formulare baut das Skript');
  assert.match(HTML, /<div id="gast"><\/div>/);
  assert.match(HTML, /<noscript>[\s\S]*Ziffer 1 der <a href="\.\/datenschutz\.html">[\s\S]*<\/noscript>/);
  assert.ok(!lies('sitemap.xml').includes('gast'), 'nicht in der Sitemap');
});

test('css/gast.css: eigener Stil mit sichtbarem Fokus fuer Knopf, Feld und Sprachwahl', () => {
  const css = lies('css/gast.css');
  assert.match(HTML, /<link rel="stylesheet" href="\.\/css\/gast\.css\?v=[^"]+">/);
  for (const sel of ['.gs-knopf:focus-visible', '.gs-feld input:focus-visible', '.gs-sprache button:focus-visible']) {
    assert.ok(css.includes(sel), sel);
  }
  assert.ok(!/url\(https?:/.test(css), 'nur eigene Schriften');
});

// ---- Verhalten: DOM-Stub und fetch-Rekorder ----------------------------------------

class Knoten {
  constructor(tag, text) {
    this.tagName = tag; this.kinder = []; this.attr = {}; this.hoerer = {}; this.parentNode = null;
    this.text = text || ''; this.value = ''; this.disabled = false; this.hidden = false;
  }
  get firstChild() { return this.kinder[0] || null; }
  get textContent() { return this.text + this.kinder.map((k) => k.textContent).join(''); }
  set textContent(v) { this.kinder = []; this.text = String(v); }
  get id() { return this.attr.id || ''; }
  appendChild(k) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = this; this.kinder.push(k); return k; }
  removeChild(k) { this.kinder = this.kinder.filter((x) => x !== k); k.parentNode = null; return k; }
  setAttribute(n, v) { this.attr[n] = String(v); }
  getAttribute(n) { return n in this.attr ? this.attr[n] : null; }
  removeAttribute(n) { delete this.attr[n]; }
  addEventListener(t, f) { (this.hoerer[t] = this.hoerer[t] || []).push(f); }
  focus() { this.fokus = true; }
  scrollIntoView(o) { this.gescrollt = o || true; }
  ausloesen(t) {
    const ev = { type: t, target: this, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; } };
    (this.hoerer[t] || []).forEach((f) => f.call(this, ev));
    return ev;
  }
  alle(pred, out = []) { for (const k of this.kinder) { if (pred(k)) out.push(k); k.alle(pred, out); } return out; }
  sichtbar() { let k = this; while (k) { if (k.hidden) return false; k = k.parentNode; } return true; }
}

const klasse = (name) => (k) => (k.getAttribute('class') || '').split(/\s+/).includes(name);

function rekorder() {
  const posts = [];
  const offen = [];
  function fetch(url, init) {
    posts.push({ url, init, body: JSON.parse(init.body) });
    return new Promise((resolve, reject) => offen.push({ resolve, reject }));
  }
  function antworte(status, daten = null) {
    offen.shift().resolve({ status, ok: status >= 200 && status < 300,
      json: () => (daten === null ? Promise.reject(new SyntaxError('leer')) : Promise.resolve(structuredClone(daten))) });
    return ruhe();
  }
  function bricht() { offen.shift().reject(new TypeError('Failed to fetch')); return ruhe(); }
  return { fetch, posts, offen, antworte, bricht };
}

function ruhe() { return new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setImmediate(r))); }

async function lade(suche = '', { hash = '', gespeichert = null } = {}) {
  const r = rekorder();
  const konsole = [];
  const ersetzt = [];
  const speicher = {};
  if (gespeichert) speicher.hotelmulin_lang = gespeichert;
  const mounts = { gast: new Knoten('DIV'), gastSprache: new Knoten('DIV') };
  const document = {
    title: '',
    documentElement: new Knoten('HTML'),
    getElementById: (id) => mounts[id] || null,
    createElement: (t) => new Knoten(String(t).toUpperCase()),
    createTextNode: (s) => new Knoten('#text', s),
  };
  const location = { search: suche, pathname: '/gast', hash, href: 'https://hotelmulin.ch/gast' + suche + hash };
  const protokoll = (art) => (...a) => konsole.push([art, a.length]);
  const win = {
    document, location, URLSearchParams, setTimeout, clearTimeout, JSON, encodeURIComponent,
    fetch: r.fetch,
    history: { replaceState: (s, t, url) => { ersetzt.push(url); location.search = ''; } },
    localStorage: { getItem: (k) => (k in speicher ? speicher[k] : null), setItem: (k, v) => { speicher[k] = String(v); } },
    console: { log: protokoll('log'), info: protokoll('info'), warn: protokoll('warn'), error: protokoll('error') },
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(TEXTE_JS, win, { filename: 'js/gast-texte.js' });
  vm.runInContext(SEITE_JS, win, { filename: 'js/gast-seite.js' });
  await ruhe();
  return { win, document, mounts, r, konsole, ersetzt, speicher, T: win.amGastTexte };
}

function teile(ctx) {
  const m = ctx.mounts.gast;
  const oben = m.alle(klasse('gs-anmeldung'))[0];
  const unten = m.alle((k) => k.getAttribute('id') === 'widerspruch')[0];
  const form = oben.alle((k) => k.tagName === 'FORM')[0];
  return {
    oben, unten, form,
    email: form.alle((k) => k.tagName === 'INPUT' && k.getAttribute('name') === 'email')[0] || null,
    knopf: form.alle((k) => k.tagName === 'BUTTON'),
    meldung: oben.alle((k) => k.getAttribute('role') === 'alert')[0],
    code: oben.alle(klasse('gs-code'))[0] || null,
    wEmail: unten.alle((k) => k.tagName === 'INPUT' && k.getAttribute('name') === 'email')[0] || null,
    wKnopf: unten.alle((k) => k.tagName === 'BUTTON'),
    wMeldung: unten.alle((k) => k.getAttribute('role') === 'alert')[0],
  };
}

function absenden(t) { return t.form.ausloesen('submit'); }

// Dienst aus und Netzfehler: Text, dann ein Link zur Adresse des Hauses in der Datenschutzerklaerung.
function mitKontakt(ctx, name) { return ctx.T.text(name, 'de') + ' ' + ctx.T.text('kontakt', 'de'); }

function kontaktLink(meldung) { return meldung.alle((k) => k.tagName === 'A').map((a) => a.getAttribute('href')); }

test('Rot zuerst: beim Laden keine Anfrage, auch nicht mit u oder b; die Parameter verlassen die Adresszeile', async () => {
  for (const suche of ['', `?u=${KENNUNG}`, `?b=${TOKEN}`, `?u=${KENNUNG}&b=${TOKEN}&q=checkin&lang=en`]) {
    const ctx = await lade(suche, { hash: '#widerspruch' });
    assert.equal(ctx.r.posts.length, 0, suche);
    assert.deepEqual(ctx.ersetzt, suche ? ['/gast#widerspruch'] : [], suche);
    assert.ok(ctx.mounts.gast.kinder.length > 0, 'Seite gezeichnet');
  }
});

test('Rot zuerst: erst der Klick auf den einen Knopf sendet genau ein POST mit der Kennung', async () => {
  const ctx = await lade(`?u=${KENNUNG}`);
  const t = teile(ctx);
  assert.equal(t.email, null, 'mit Kennung kein Adressfeld');
  assert.equal(t.knopf.length, 1);
  assert.equal(t.knopf[0].textContent, ctx.T.text('knopfJa', 'de'));
  assert.equal(t.knopf[0].getAttribute('type'), 'submit');
  absenden(t);
  absenden(t);
  assert.equal(ctx.r.posts.length, 1, 'kein zweites POST waehrend der ersten Anfrage');
  const p = ctx.r.posts[0];
  assert.equal(p.url, BASIS + BESTAETIGEN);
  assert.equal(p.init.method, API.methode);
  assert.equal(p.init.headers['Content-Type'], API.inhalt);
  assert.deepEqual(p.body, { kennung: KENNUNG });
  assert.equal(t.knopf[0].disabled, true);
});

test('Code mit Geltung: Code, Gueltigkeit und Geltung nach der Antwort 200 code', async () => {
  const ctx = await lade(`?u=${KENNUNG}`);
  absenden(teile(ctx));
  await ctx.r.antworte(200, { status: 'code', code: CODE, gueltigBis: '2027-12-31' });
  const t = teile(ctx);
  assert.equal(t.meldung.textContent, ctx.T.text('code', 'de'));
  assert.equal(t.meldung.hidden, false);
  assert.equal(t.code.textContent, CODE);
  assert.ok(t.code.sichtbar());
  const text = t.oben.textContent;
  for (const satz of ctx.T.geltung('de', '2027-12-31')) assert.ok(text.includes(satz), satz);
  assert.match(text, /31\. Dezember 2027/);
  assert.equal(t.form.hidden, true, 'kein zweiter Klick');
  assert.deepEqual(ctx.konsole, []);
});

test('mit Parameter b sendet der Knopf das Token, schon vergeben zeigt Code und Ausweg', async () => {
  const ctx = await lade(`?b=${TOKEN}`);
  const t = teile(ctx);
  assert.equal(t.knopf[0].textContent, ctx.T.text('knopfBestaetigen', 'de'));
  absenden(t);
  assert.deepEqual(ctx.r.posts[0].body, { token: TOKEN });
  await ctx.r.antworte(200, { status: 'schon', code: CODE, gueltigBis: '2027-06-30' });
  const n = teile(ctx);
  assert.equal(n.meldung.textContent, ctx.T.text('schon', 'de'));
  assert.equal(n.code.textContent, CODE);
});

test('eingeloest zeigt keinen Code; eine 200 ohne gueltigen Code gilt als Netzfehler', async () => {
  const ctx = await lade(`?u=${KENNUNG}`);
  absenden(teile(ctx));
  await ctx.r.antworte(200, { status: 'eingeloest', code: CODE, gueltigBis: '2027-06-30' });
  assert.equal(teile(ctx).meldung.textContent, ctx.T.text('eingeloest', 'de'));
  assert.equal(teile(ctx).code, null);
  const kaputt = await lade(`?u=${KENNUNG}`);
  absenden(teile(kaputt));
  await kaputt.r.antworte(200, { status: 'code', code: '<b>x</b>', gueltigBis: '2027-06-30' });
  assert.equal(teile(kaputt).meldung.textContent, mitKontakt(kaputt, 'netzfehler'));
  assert.equal(teile(kaputt).code, null);
});

test('unbekannt und abgelaufen: Text, danach Anmeldung mit Adresse statt Kennung', async () => {
  for (const [status, name] of [[404, 'unbekannt'], [410, 'abgelaufen']]) {
    const ctx = await lade(`?u=${KENNUNG}`);
    absenden(teile(ctx));
    await ctx.r.antworte(status);
    const t = teile(ctx);
    assert.equal(t.meldung.textContent, ctx.T.text(name, 'de'), name);
    assert.ok(t.email && t.email.sichtbar(), name + ': Adressfeld');
    assert.ok(t.wEmail, name + ': Widerspruch fragt nach der Adresse');
    assert.equal(t.knopf[0].disabled, false);
  }
});

test('Anmeldung ohne Parameter: Label, Pflichtfeld, Fehler am Feld, Quelle website', async () => {
  const ctx = await lade('');
  let t = teile(ctx);
  assert.ok(t.email, 'Adressfeld');
  const label = t.form.alle((k) => k.tagName === 'LABEL')[0];
  assert.ok(label.alle((k) => k === t.email).length === 1, 'Feld im Label');
  assert.ok(label.textContent.startsWith(ctx.T.text('email', 'de')));
  assert.equal(t.email.getAttribute('type'), 'email');
  assert.equal(t.email.getAttribute('autocomplete'), 'email');
  absenden(t);
  assert.equal(ctx.r.posts.length, 0, 'leer geht nicht hinaus');
  assert.equal(t.email.getAttribute('aria-invalid'), 'true');
  const fehler = t.form.alle((k) => k.getAttribute('id') === t.email.getAttribute('aria-describedby'))[0];
  assert.equal(fehler.textContent, ctx.T.text('emailFehlt', 'de'));
  assert.equal(t.email.fokus, true);
  t.email.value = 'gast@example';
  absenden(t);
  assert.equal(ctx.r.posts.length, 0);
  assert.equal(fehler.textContent, ctx.T.text('emailFalsch', 'de'));
  t.email.value = '  ' + EMAIL + ' ';
  absenden(t);
  assert.equal(ctx.r.posts.length, 1);
  assert.equal(ctx.r.posts[0].url, BASIS + ANMELDEN);
  assert.deepEqual(ctx.r.posts[0].body, { email: EMAIL, quelle: 'website', sprache: 'de' });
  assert.equal(t.email.getAttribute('aria-invalid'), null);
  await ctx.r.antworte(202, {});
  t = teile(ctx);
  assert.equal(t.meldung.textContent, ctx.T.text('angenommen', 'de'));
  assert.equal(t.form.hidden, true);
});

test('die Quelle kommt aus Parameter q, sonst website; die Sprache aus lang oder der gespeicherten Wahl', async () => {
  const faelle = [
    ['?q=checkin', null, 'checkin', 'de'], ['?q=CHECKIN&lang=en', null, 'checkin', 'en'],
    ['?q=fremd', 'en', 'website', 'en'], ['?q=', null, 'website', 'de'], ['?lang=de', 'en', 'website', 'de'],
  ];
  for (const q of API.quellen) faelle.push([`?q=${q}`, null, q, 'de']);
  for (const [suche, gespeichert, quelle, sprache] of faelle) {
    const ctx = await lade(suche, { gespeichert });
    const t = teile(ctx);
    t.email.value = EMAIL;
    absenden(t);
    assert.deepEqual(ctx.r.posts[0].body, { email: EMAIL, quelle, sprache }, suche);
    assert.equal(ctx.document.documentElement.getAttribute('lang'), sprache);
  }
});

test('Dienst aus und Netzfehler: Text mit Link zur Adresse des Hauses, der Knopf ist wieder frei', async () => {
  const ctx = await lade('');
  let t = teile(ctx);
  t.email.value = EMAIL;
  absenden(t);
  await ctx.r.antworte(404);
  t = teile(ctx);
  assert.equal(t.meldung.textContent, mitKontakt(ctx, 'dienst_aus'));
  assert.deepEqual(kontaktLink(t.meldung), ['./datenschutz.html']);
  assert.equal(t.knopf[0].disabled, false);
  absenden(t);
  await ctx.r.bricht();
  t = teile(ctx);
  assert.equal(t.meldung.textContent, mitKontakt(ctx, 'netzfehler'));
  assert.deepEqual(kontaktLink(t.meldung), ['./datenschutz.html']);
  assert.equal(t.knopf[0].disabled, false);
  absenden(t);
  assert.equal(ctx.r.posts.length, 3);
});

test('jeder Zustand der Fixture entsteht aus seiner Route und seinem Status', async () => {
  const { win } = await lade('');
  const z = win.amGastSeite.zustand;
  const antwort = (name) => (name ? { status: name, code: CODE, gueltigBis: '2027-01-31' } : null);
  for (const [name, f] of Object.entries(API.zustaende)) {
    for (const route of f.routen) {
      const status = f.status === null ? 500 : f.status;
      const erwartet = name === 'dienst_aus' || route !== BESTAETIGEN || f.status !== API.aus_status ? name : 'unbekannt';
      assert.equal(z(route, status, antwort(f.antwort)), erwartet, `${name} ${route}`);
    }
  }
  assert.equal(z(BESTAETIGEN, API.aus_status, null), 'unbekannt', 'Schalter aus liest sich auf bestaetigen als unbekannt');
  assert.equal(z(ANMELDEN, 429, null), 'netzfehler');
  assert.equal(z(BESTAETIGEN, 200, { status: 'anders', code: CODE, gueltigBis: '2027-01-31' }), 'netzfehler');
});

test('Widerspruch und Loeschwunsch: eigener Abschnitt mit je einem Knopf, mit Kennung ohne Adresse', async () => {
  for (const [nr, loeschen] of [[0, false], [1, true]]) {
    const ctx = await lade(`?u=${KENNUNG}`);
    let t = teile(ctx);
    assert.equal(t.unten.getAttribute('id'), 'widerspruch');
    assert.equal(t.wEmail, null);
    assert.deepEqual(t.wKnopf.map((k) => k.textContent), [ctx.T.text('knopfWiderspruch', 'de'), ctx.T.text('knopfLoeschen', 'de')]);
    t.wKnopf[nr].ausloesen('click');
    t.wKnopf[nr].ausloesen('click');
    assert.equal(ctx.r.posts.length, 1);
    assert.equal(ctx.r.posts[0].url, BASIS + WIDERSPRUCH);
    assert.deepEqual(ctx.r.posts[0].body, { kennung: KENNUNG, loeschen });
    await ctx.r.antworte(200, {});
    t = teile(ctx);
    const erwartet = ctx.T.text('widerspruch', 'de') + (loeschen ? ' ' + ctx.T.text('geloescht', 'de') : '');
    assert.equal(t.wMeldung.textContent, erwartet);
    assert.equal(t.wKnopf.every((k) => !k.sichtbar() || k.disabled), true, 'erledigt');
  }
});

test('Widerspruch ohne Kennung: Adresse ist Pflicht, Schalter aus verweist auf die Adresse des Hauses', async () => {
  const ctx = await lade('');
  let t = teile(ctx);
  assert.ok(t.wEmail);
  t.wKnopf[1].ausloesen('click');
  assert.equal(ctx.r.posts.length, 0);
  assert.equal(t.wEmail.getAttribute('aria-invalid'), 'true');
  t.wEmail.value = EMAIL;
  t.wKnopf[1].ausloesen('click');
  assert.deepEqual(ctx.r.posts[0].body, { email: EMAIL, loeschen: true });
  await ctx.r.antworte(404);
  t = teile(ctx);
  assert.equal(t.wMeldung.textContent, mitKontakt(ctx, 'dienst_aus'));
  assert.deepEqual(kontaktLink(t.wMeldung), ['./datenschutz.html']);
  assert.equal(t.wKnopf[1].disabled, false);
});

test('Sprachwahl: Texte, Titel und lang wechseln ohne Anfrage, getippte Adresse bleibt', async () => {
  const ctx = await lade('?q=checkin');
  teile(ctx).email.value = EMAIL;
  const knoepfe = ctx.mounts.gastSprache.alle((k) => k.tagName === 'BUTTON');
  assert.deepEqual(knoepfe.map((k) => k.getAttribute('aria-pressed')), ['true', 'false']);
  knoepfe[1].ausloesen('click');
  await ruhe();
  assert.equal(ctx.r.posts.length, 0);
  assert.equal(ctx.document.documentElement.getAttribute('lang'), 'en');
  assert.equal(ctx.document.title, ctx.T.text('seitentitel', 'en'));
  assert.equal(ctx.speicher.hotelmulin_lang, 'en');
  const t = teile(ctx);
  assert.equal(t.knopf[0].textContent, ctx.T.text('knopfJa', 'en'));
  assert.equal(t.email.value, EMAIL);
  absenden(t);
  assert.deepEqual(ctx.r.posts[0].body, { email: EMAIL, quelle: 'checkin', sprache: 'en' });
  assert.deepEqual(Object.keys(ctx.speicher), ['hotelmulin_lang'], 'nur die Sprachwahl im Speicher');
});

test('Anker #widerspruch holt den Abschnitt nach dem Zeichnen in die Ansicht', async () => {
  const ctx = await lade(`?u=${KENNUNG}`, { hash: '#widerspruch' });
  assert.ok(teile(ctx).unten.gescrollt);
});

// ---- Datenschutzerklaerung ------------------------------------------------------

test('datenschutz.html traegt Ziffer 2a zwischen 2 und 3 mit dem Text C3', () => {
  const html = lies('datenschutz.html');
  const ziffern = [...html.matchAll(/<h2>([0-9]+a?)\. /g)].map((m) => m[1]);
  assert.deepEqual(ziffern, ['1', '2', '2a', '3', '4', '5', '6', '7', '8', '9', '10', '11']);
  const abschnitt = /<h2>2a\. [\s\S]*?(?=<h2>3\. )/.exec(html)[0].replace(/\s+/g, ' ');
  for (const satz of [
    'Wenn Sie bei uns gebucht haben, verwenden wir Ihre E-Mail-Adresse, um Sie über ähnliche Angebote des Hauses zu informieren.',
    'Sie können dem jederzeit widersprechen, mit dem Abmeldelink in jeder Nachricht oder formlos an die Adresse in Ziffer 1.',
    'Für den Newsletter speichern wir Ihre Adresse, den Zeitpunkt der Anmeldung und der Bestätigung.',
    'Den Versand besorgt ein von uns selbst betriebenes Werkzeug über einen Maildienst mit Rechenzentrum in der EU.',
    'hat uns der frühere Betreiber sein Gästeverzeichnis übergeben (Name, Anschrift, Telefonnummer, E-Mail-Adresse, Sprache).',
    'Ohne Anmeldung verwenden wir die Angaben nicht für Werbung und löschen sie 60 Tage nach der Mitteilung aus unserer Versandliste.',
    'Sie können der Verwendung jederzeit widersprechen und die Löschung verlangen.',
  ]) assert.ok(abschnitt.includes(satz), satz);
  assert.ok(!abschnitt.includes('['), 'kein offener Platzhalter');
  assert.ok(!abschnitt.includes('\u2014'));
});
