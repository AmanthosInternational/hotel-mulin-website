// Segment 3 des Bauplans mulin-gaestecode (K4): Texte zum Gaestecode (js/gast-texte.js) und die Bausteine
// der Buchungsstrecke (js/gast-code.js). Beide laufen in einer vm mit einem kleinen DOM-Stub; die Codeform
// kommt aus der Fixture tests/fixtures/gast-api.json. Codes entstehen zur Laufzeit aus dem Alphabet der
// Fixture, nie als Wert in dieser Datei; Rabattzahl und Daten nur synthetisch.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const lies = (p) => readFileSync(join(root, p), 'utf8');
const API = JSON.parse(lies('tests/fixtures/gast-api.json'));
const TEXTE_JS = lies('js/gast-texte.js');
const CODE_JS = lies('js/gast-code.js');
const FORM = new RegExp(API.codeform.muster);
const CODE = API.codeform.praefix + API.codeform.alphabet.slice(3, 11);
const ZWEITER = API.codeform.praefix + API.codeform.alphabet.slice(20, 28);

// ---- kleiner DOM-Stub ----
class Knoten {
  constructor(tag, text) {
    this.tagName = tag; this.kinder = []; this.attr = {}; this.hoerer = {}; this.parentNode = null;
    this.text = text || ''; this.checked = false; this.defaultChecked = false; this.value = '';
  }
  get firstChild() { return this.kinder[0] || null; }
  get textContent() { return this.text + this.kinder.map((k) => k.textContent).join(''); }
  set textContent(v) { this.kinder = []; this.text = String(v); }
  appendChild(k) { if (k.parentNode) k.parentNode.removeChild(k); k.parentNode = this; this.kinder.push(k); return k; }
  removeChild(k) { this.kinder = this.kinder.filter((x) => x !== k); k.parentNode = null; return k; }
  setAttribute(n, v) { this.attr[n] = String(v); }
  getAttribute(n) { return n in this.attr ? this.attr[n] : null; }
  removeAttribute(n) { delete this.attr[n]; }
  addEventListener(t, f) { (this.hoerer[t] = this.hoerer[t] || []).push(f); }
  alle(pred, out = []) { for (const k of this.kinder) { if (pred(k)) out.push(k); k.alle(pred, out); } return out; }
}

// wiederhergestellt: der Browser stellt den Formularzustand wieder her (Zurueck, Neuladen), jedes neue
// Eingabefeld kommt also schon angekreuzt an. Genau dagegen steht der Guard in kaestchen().
function lade({ texte = TEXTE_JS, wiederhergestellt = false } = {}) {
  const konsole = [];
  const document = {
    createElement: (t) => {
      const k = new Knoten(String(t).toUpperCase());
      if (wiederhergestellt && k.tagName === 'INPUT') { k.checked = true; k.defaultChecked = true; }
      return k;
    },
    createTextNode: (s) => new Knoten('#text', s),
  };
  const protokoll = (art) => (...a) => konsole.push([art, a.length]);
  const win = {
    document, encodeURIComponent,
    console: { log: protokoll('log'), info: protokoll('info'), warn: protokoll('warn'), error: protokoll('error') },
  };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(texte, win, { filename: 'js/gast-texte.js' });
  vm.runInContext(CODE_JS, win, { filename: 'js/gast-code.js' });
  return { win, document, konsole, mount: () => new Knoten('DIV') };
}

function mitRabatt(zahl) { return TEXTE_JS.replace(/rabatt: '[^']*'/, `rabatt: '${zahl}'`); }

function alleTexte(win) {
  const out = [];
  for (const s of API.sprachen) {
    for (const z of Object.keys(API.zustaende)) out.push(win.amGastTexte.text(z, s));
    out.push(...win.amGastTexte.geltung(s), ...win.amGastTexte.geltung(s, '2027-12-31'));
    for (const st of API.buchungsstrecke.angebote.antwort.gastcode) out.push(win.amGastcode.meldung(st, s));
  }
  return out;
}

// ---- Texte ----------------------------------------------------------------

test('jeder Zustand der Fixture hat einen Text in de und en, und die zwei Sprachen unterscheiden sich', () => {
  const { win } = lade();
  for (const z of Object.keys(API.zustaende)) {
    const de = win.amGastTexte.text(z, 'de');
    const en = win.amGastTexte.text(z, 'en');
    assert.ok(de.length > 20 && en.length > 20, z);
    assert.notEqual(de, en, z);
    assert.doesNotMatch(de + en, /\{[a-z]+\}/, z + ': Platzhalter offen');
  }
  assert.equal(win.amGastTexte.text('angenommen', 'xx'), win.amGastTexte.text('angenommen', 'de'));
});

test('schon vergeben nennt den Ausweg: offene Buchung ueber den Link in der Mail bezahlen oder nach Verfall neu', () => {
  const { win } = lade();
  const de = win.amGastTexte.text('schon', 'de');
  assert.match(de, /schon vergeben/);
  assert.match(de, /bezahlen Sie diese über den Link in der Mail/);
  assert.match(de, /versuchen Sie es neu, sobald die offene Buchung verfallen ist/);
  const en = win.amGastTexte.text('schon', 'en');
  assert.match(en, /pay for it with the link in the email/);
  assert.match(en, /try again once the open booking has expired/);
});

test('Dienst aus und Netzfehler nennen einen Weg ohne die Seite (Adresse in Ziffer 1 der Datenschutzerklaerung)', () => {
  const { win } = lade();
  for (const s of API.sprachen) {
    for (const z of ['dienst_aus', 'netzfehler']) assert.match(win.amGastTexte.text(z, s), /(Ziffer|section) 1/, z + s);
  }
});

test('Geltung nach E3: Aufenthalte ab dem ersten Tag, nur nicht erstattbar, Ausnahmen, zwoelf Monate', () => {
  const { win } = lade();
  const g = win.amGastTexte.GELTUNG;
  const de = win.amGastTexte.geltung('de').join(' ');
  assert.ok(de.includes(win.amGastTexte.datum(g.aufenthaltAb, 'de')));
  assert.match(de, /nicht erstattbaren Preis/);
  assert.match(de, /Freitag und Samstag im Februar/);
  assert.match(de, /kleine Einzelzimmer/);
  assert.match(de, /zwölf Monate/);
  assert.ok(de.includes(win.amGastTexte.datum(g.sommerBis, 'de')));
  const en = win.amGastTexte.geltung('en').join(' ');
  assert.match(en, /non-refundable rate/);
  assert.match(en, /Fridays and Saturdays in February/);
  assert.match(en, /small single room/);
  assert.match(en, /twelve months/);
  // Mit gueltigBis aus der Antwort steht das Datum statt der Frist.
  const bis = win.amGastTexte.geltung('de', '2027-12-31').join(' ');
  assert.match(bis, /31\. Dezember 2027/);
  assert.doesNotMatch(bis, /zwölf Monate/);
});

test('Daten stehen je genau einmal in GELTUNG, kein Text traegt ein eigenes Jahr', () => {
  const iso = TEXTE_JS.match(/\d{4}-\d{2}-\d{2}/g);
  const block = /var GELTUNG = \{[\s\S]*?\};/.exec(TEXTE_JS)[0];
  assert.deepEqual(iso, block.match(/\d{4}-\d{2}-\d{2}/g));
  assert.equal(new Set(iso).size, iso.length);
  const texte = /var TEXTE = \{[\s\S]*?\n\};/.exec(TEXTE_JS)[0];
  assert.doesNotMatch(texte, /20\d\d/);
  // Ein anderes Datum in GELTUNG wirkt auf jeden Satz, ohne dass ein Text sich aendert.
  const { win } = lade({ texte: TEXTE_JS.replace(/aufenthaltAb: '[^']*'/, "aufenthaltAb: '2031-03-04'") });
  assert.match(win.amGastTexte.geltung('de')[0], /4\. März 2031/);
  assert.match(win.amGastTexte.geltung('en')[0], /4 March 2031/);
});

test('Rabattzahl: ein einziges Datum, leer heisst Text ohne Zahl', () => {
  assert.equal((TEXTE_JS.match(/\brabatt: '/g) || []).length, 1);
  const leer = lade();
  assert.equal(leer.win.amGastTexte.GELTUNG.rabatt, '');
  for (const t of alleTexte(leer.win)) assert.doesNotMatch(t, /\d+\s*(Prozent|percent|%)/, t);
  assert.doesNotMatch(leer.win.amGastcode.meldung('ok', 'de'), /\d/);
  const mit = lade({ texte: mitRabatt('7') });
  assert.ok(mit.win.amGastTexte.geltung('de').includes('Er gilt nur für den nicht erstattbaren Preis und senkt ihn um 7 Prozent.'));
  assert.match(mit.win.amGastTexte.geltung('en').join(' '), /by 7 percent/);
  assert.match(mit.win.amGastcode.meldung('ok', 'de'), /7 Prozent/);
  // Keine ganze Zahl zaehlt als leer.
  const kaputt = lade({ texte: mitRabatt('7%') });
  assert.doesNotMatch(kaputt.win.amGastTexte.geltung('de').join(' '), /Prozent/);
});

test('Texte in Schweizer Orthografie und ohne Gedankenstrich', () => {
  const { win } = lade({ texte: mitRabatt('7') });
  const quellen = [TEXTE_JS, CODE_JS, ...alleTexte(win)];
  for (const q of quellen) {
    assert.ok(!q.includes('\u2014'), 'Gedankenstrich U+2014');
    assert.ok(!q.includes('\u2013'), 'Halbgeviertstrich U+2013');
    assert.ok(!q.includes('ß'), 'scharfes s');
  }
});

// ---- Bausteine der Buchungsstrecke -------------------------------------------

test('form() folgt der Codeform der Fixture, gross und ohne Leerzeichen und Bindestriche', () => {
  const { win } = lade();
  const f = win.amGastcode.form;
  const zeichen = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_.+/';
  for (const z of zeichen) {
    for (const stelle of [2, 6, 9]) {
      const probe = CODE.slice(0, stelle) + z + CODE.slice(stelle + 1);
      const erwartet = FORM.test(probe.toUpperCase()) ? probe.toUpperCase() : null;
      assert.equal(f(probe), erwartet, probe);
    }
  }
  assert.equal(f(' ' + CODE.slice(0, 4).toLowerCase() + ' - ' + CODE.slice(4) + ' '), CODE);
  for (const nein of [CODE.slice(0, -1), CODE + '2', 'MX' + CODE.slice(2), '', null, undefined, 42, {}]) {
    assert.equal(f(nein), null, String(nein));
  }
});

test('suchzusatz() haengt den Code an die Angebotsabfrage und merkt ihn fuer felder()', () => {
  const { win } = lade();
  const g = win.amGastcode;
  assert.deepEqual({ ...g.felder() }, {});
  assert.equal(g.suchzusatz(CODE.toLowerCase()), '&' + Object.keys(API.buchungsstrecke.angebote.parameter)[0] + '=' + CODE);
  assert.deepEqual({ ...g.felder() }, { gastcode: CODE });
  // Eine neue Suche mit anderem Code ersetzt ihn, eine Suche ohne Code loescht ihn.
  g.suchzusatz(ZWEITER);
  assert.equal(g.felder().gastcode, ZWEITER);
  assert.equal(g.suchzusatz('kein code'), '');
  assert.equal(g.felder().gastcode, undefined);
  assert.equal(g.suchzusatz(''), '');
});

test('felder() traegt nur Felder der Fixture fuer POST /api/bookings', () => {
  const { win } = lade();
  const g = win.amGastcode;
  g.suchzusatz(CODE);
  const box = g.kaestchen(new Knoten('DIV'), 'de');
  box.checked = true;
  const f = g.felder();
  assert.deepEqual(Object.keys(f).sort(), Object.keys(API.buchungsstrecke.buchung.felder).sort());
  assert.deepEqual({ ...f }, { gastcode: CODE, newsletter: true });
});

test('Rot zuerst: kaestchen() ist nie vorangekreuzt, auch wenn der Browser den Zustand wiederherstellt', () => {
  for (const wiederhergestellt of [false, true]) {
    const { win } = lade({ wiederhergestellt });
    const mount = new Knoten('DIV');
    mount.appendChild(new Knoten('P', 'vorher-xyz'));
    const box = win.amGastcode.kaestchen(mount, 'de');
    assert.equal(box.tagName, 'INPUT');
    assert.equal(box.getAttribute('type'), 'checkbox');
    assert.equal(box.checked, false, 'angekreuzt');
    assert.equal(box.defaultChecked, false, 'vorangekreuzt');
    assert.equal(box.getAttribute('checked'), null);
    assert.equal(box.getAttribute('autocomplete'), 'off');
    assert.equal(win.amGastcode.felder().newsletter, false);
    assert.ok(!mount.textContent.includes('vorher-xyz'), 'Mount geleert');
  }
});

test('kaestchen(): Label mit dem Text C2 in de und en, Haken des Gastes kommt in felder()', () => {
  const { win } = lade();
  const mount = new Knoten('DIV');
  const box = win.amGastcode.kaestchen(mount, 'de');
  const label = mount.alle((k) => k.tagName === 'LABEL')[0];
  assert.ok(label && label.alle((k) => k === box).length === 1, 'Kaestchen steht im Label');
  assert.equal(label.textContent, win.amGastTexte.text('c2', 'de'));
  assert.match(label.textContent, /^Ja, ich möchte den Newsletter des Hotel Mulin erhalten/);
  box.checked = true;
  assert.equal(win.amGastcode.felder().newsletter, true);
  const en = new Knoten('DIV');
  win.amGastcode.kaestchen(en, 'en');
  assert.match(en.textContent, /^Yes, I would like to receive the Hotel Mulin newsletter/);
  // Das neue Kaestchen ersetzt das alte, ohne den Haken zu uebernehmen.
  assert.equal(win.amGastcode.felder().newsletter, false);
});

test('hinweis(): Satz C1 mit Link zum Widerspruch auf /gast', () => {
  const { win } = lade();
  for (const s of API.sprachen) {
    const mount = new Knoten('DIV');
    win.amGastcode.hinweis(mount, s);
    const t = win.amGastTexte;
    assert.equal(mount.textContent, t.text('c1Vor', s) + t.text('c1Link', s) + t.text('c1Nach', s));
    const a = mount.alle((k) => k.tagName === 'A');
    assert.equal(a.length, 1);
    assert.match(a[0].getAttribute('href'), /^\.\/gast\.html(\?lang=en)?#widerspruch$/);
    assert.equal(a[0].getAttribute('href').includes('lang=en'), s === 'en');
    assert.equal(a[0].getAttribute('rel'), 'noopener');
  }
  assert.match(win.amGastTexte.text('c1Vor', 'de'), /^Wir verwenden Ihre E-Mail-Adresse auch, um Sie gelegentlich über Angebote/);
});

test('meldung(): ein Text je Wert des Felds gastcode der Angebotsantwort, vergeben mit Ausweg', () => {
  const { win } = lade();
  for (const s of API.sprachen) {
    for (const st of API.buchungsstrecke.angebote.antwort.gastcode) assert.ok(win.amGastcode.meldung(st, s).length > 10, st + s);
    assert.equal(win.amGastcode.meldung('fremd', s), '');
  }
  assert.match(win.amGastcode.meldung('vergeben', 'de'), /über den Link in der Mail/);
  assert.match(win.amGastcode.meldung('vergeben', 'en'), /once it has expired/);
});

test('ohne js/gast-texte.js bleibt der Baustein still: kein Kaestchen, kein newsletter', () => {
  const win = { document: { createElement: (t) => new Knoten(t), createTextNode: (s) => new Knoten('#text', s) }, encodeURIComponent };
  win.window = win;
  vm.createContext(win);
  vm.runInContext(CODE_JS, win, { filename: 'js/gast-code.js' });
  const mount = new Knoten('DIV');
  assert.equal(win.amGastcode.kaestchen(mount, 'de'), null);
  assert.equal(mount.kinder.length, 0);
  assert.deepEqual({ ...win.amGastcode.felder() }, {});
});

test('die Bausteine schreiben nichts in die Konsole', () => {
  const { win, konsole } = lade();
  win.amGastcode.suchzusatz(CODE);
  win.amGastcode.kaestchen(new Knoten('DIV'), 'de');
  win.amGastcode.hinweis(new Knoten('DIV'), 'en');
  win.amGastcode.felder();
  assert.deepEqual(konsole, []);
});

test('js/gast-code.js ist nur in die zwei Buchungsseiten eingebunden, nach den Texten', () => {
  const seiten = readdirSync(root).filter((d) => d.endsWith('.html'));
  const mit = seiten.filter((s) => lies(s).includes('gast-code.js')).sort();
  assert.deepEqual(mit, ['index.html', 'sofortbuchung.html']);
  for (const s of mit) {
    const html = lies(s);
    assert.match(html, /js\/gast-texte\.js\?v=\w+" defer><\/script>\s*<script src="\.\/js\/gast-code\.js\?v=\w+" defer><\/script>/, s);
    // css/gast.css gehoert der Seite /gast allein (globale Selektoren).
    assert.doesNotMatch(html, /<link[^>]+css\/gast\.css/, s);
  }
});

test('kein Wert in Codeform in den Dateien des Segments (nur die Fixture nennt die Form)', () => {
  const muster = new RegExp(API.codeform.muster.slice(1, -1));
  const dateien = ['gast.html', 'datenschutz.html', 'css/gast.css', 'js/gast-texte.js', 'js/gast-code.js',
    'js/gast-seite.js', 'tests/gast-code.test.mjs', 'tests/gast-seite.test.mjs'];
  for (const d of dateien) {
    // In datenschutz.html gehoert nur Ziffer 2a zum Segment; Ziffer 1 nennt die Adresse des Hauses.
    const inhalt = d === 'datenschutz.html' ? /<h2>2a\. [\s\S]*?(?=<h2>3\. )/.exec(lies(d))[0] : lies(d);
    assert.doesNotMatch(inhalt, muster, d);
    for (const adresse of inhalt.match(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g) || []) {
      assert.ok(/@example\.com$/.test(adresse), d + ': ' + adresse);
    }
  }
});
