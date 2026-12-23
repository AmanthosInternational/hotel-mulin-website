// Segment 11 des Bauplans mulin-sofortbuchung (Nachtrag 14, Kontrakt K6): Konversion der
// Sofortseite. Kern: die fuenf Funktionen aus K6 mit den Guards
// test_flexibel_nur_mit_frist_in_der_zukunft und test_alte_bewertung_verschwindet.
// Seite: echter Kern, echte Seite und echtes Formular in einem kleinen Fake-DOM (vm),
// fetch ist ein Stub, nie ein Netzaufruf; der Tag ist fest (25.11.2026, 12:00 Uhr in
// Brigels), damit der Lauf auch unter TZ=America/New_York gleich ausfaellt.
// Alle Daten synthetisch (tests/fixtures/*k6*), Gast nur gast@example.com.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..');
const require = createRequire(import.meta.url);
const lies = (p) => readFileSync(join(root, p), 'utf8');
const kern = require(join(root, 'js', 'sofort-kern.js'));
const deeplink = require(join(root, 'js', 'deeplink.js'));
const K6 = JSON.parse(lies('tests/fixtures/sofort-k6-angebote.json'));
const OFFERS = JSON.parse(lies('tests/fixtures/offers-mubrig-k6.json')).offers;
const VERTRAUEN = JSON.parse(lies('tests/fixtures/sofort-k6-vertrauen.json'));
const [FESTTAGE, JANUAR, OHNE] = K6;
const NONREF = OFFERS.find((o) => o.ratePlanCode === 'NONREFBB_IBE');
const FLEX = OFFERS.find((o) => o.ratePlanCode === 'STANDARDBB_IBE');
const JETZT = new Date('2026-11-25T12:00:00+01:00');
const HEUTE = '2026-11-25';
const NICHT = { art: 'nicht_erstattbar', frist: null, zeit: null };

const mit = (o, felder) => Object.assign({}, o, felder);
const flexMit = (felder) => mit(FLEX, felder);
const gebuehr = (felder) => Object.assign({}, FLEX.cancellationFee, felder);
const plain = (x) => JSON.parse(JSON.stringify(x));
const ruhe = () => new Promise((r) => setImmediate(r)).then(() => new Promise((r) => setImmediate(r)));

// ---- Fake-DOM: nur was Seite und Formular brauchen ------------------------------

class Knoten {
  constructor(tag, text) {
    this.tagName = tag; this.kinder = []; this.attrs = {}; this.hoerer = {}; this.parentNode = null;
    this.text = text === undefined ? '' : String(text); this.value = ''; this.disabled = false; this.hidden = false;
  }
  get className() { return this.attrs.class || ''; }
  set className(v) { this.attrs.class = String(v); }
  get firstChild() { return this.kinder[0] || null; }
  // Wie im DOM: Text ist ein Kindknoten, removeChild leert also auch den Text.
  get textContent() { return this.tagName === '#text' ? this.text : this.kinder.map((k) => k.textContent).join(''); }
  set textContent(v) { this.kinder = []; if (String(v)) this.appendChild(new Knoten('#text', v)); }
  appendChild(k) { return this.insertBefore(k, null); }
  insertBefore(k, vor) {
    if (k.parentNode) k.parentNode.removeChild(k);
    const i = vor ? this.kinder.indexOf(vor) : -1;
    this.kinder.splice(i < 0 ? this.kinder.length : i, 0, k);
    k.parentNode = this;
    return k;
  }
  removeChild(k) { this.kinder = this.kinder.filter((x) => x !== k); k.parentNode = null; return k; }
  setAttribute(n, v) { this.attrs[n] = String(v); }
  getAttribute(n) { return n in this.attrs ? this.attrs[n] : null; }
  removeAttribute(n) { delete this.attrs[n]; }
  addEventListener(t, f) { (this.hoerer[t] ||= []).push(f); }
  ausloesen(t) {
    const ev = { type: t, target: this, preventDefault() {} };
    (this.hoerer[t] || []).forEach((f) => f.call(this, ev));
    return ev;
  }
  click() { if (!this.disabled) this.ausloesen('click'); }
  alle(pred, out = []) { for (const k of this.kinder) { if (pred(k)) out.push(k); k.alle(pred, out); } return out; }
  hat(cls) { return this.className.split(' ').includes(cls); }
}

// Fester Tag fuer new Date() in der vm; Date mit Argumenten bleibt unveraendert.
const JETZT_MS = JETZT.getTime();
class FesterTag extends Date {
  constructor(...a) { if (a.length) super(...a); else super(JETZT_MS); }
  static now() { return JETZT_MS; }
}

const LIVE = { property: 'MUBRIG', offers: OFFERS };
const ZAHLUNGSLINK = 'https://eu.adyen.link/PLTESTMOCK';
const FEHLT = Symbol('fehlt');
const tagVon = (url) => new URL(url).searchParams.get('arrival');
const antwortVon = (status, daten) => ({ ok: status >= 200 && status < 300, status,
  json: () => Promise.resolve(structuredClone(daten)) });

// antwort(url, nr) liefert [status, daten], 'netz' oder ein Promise davon; Standard LIVE.
// post liefert die Antwort auf POST /api/bookings, Standard 201 mit Zahlungslink.
function seite({ suche = '', angebote = K6, vertrauen = VERTRAUEN, antwort, post } = {}) {
  const main = new Knoten('MAIN');
  const liste = main.appendChild(new Knoten('DIV'));
  liste.setAttribute('id', 'sofortListe');
  const auf = { fetch: [], posts: [], plausible: [], meta: [], oeffnen: [], nav: [], konsole: [] };
  const ctx = vm.createContext({});
  ctx.window = ctx;
  Object.assign(ctx, { Date: FesterTag, URL, URLSearchParams, setTimeout, clearTimeout, amDeepLink: deeplink });
  ctx.console = { log: (...a) => auf.konsole.push(a.length), warn: (...a) => auf.konsole.push(a.length),
    error: (...a) => auf.konsole.push(a.length), info: (...a) => auf.konsole.push(a.length) };
  let href = 'http://localhost:8080/sofortbuchung' + suche;
  ctx.location = { search: suche, get href() { return href; }, set href(v) { auf.nav.push(String(v)); href = String(v); } };
  ctx.document = { readyState: 'complete', getElementById: (id) => (id === 'sofortListe' ? liste : null),
    createElement: (t) => new Knoten(String(t).toUpperCase()), createTextNode: (s) => new Knoten('#text', s),
    addEventListener() {} };
  ctx.plausible = (name, opts) => auf.plausible.push(plain([name, opts]));
  ctx.amMeta = { event: (n, d) => auf.meta.push(plain([n, d === undefined ? null : d])), tracking: () => null };
  ctx.fetch = (url, init) => {
    if (init && init.method === 'POST') {
      auf.posts.push(JSON.parse(init.body));
      return Promise.resolve(post ? post() : [201, { success: true, paymentLink: ZAHLUNGSLINK }])
        .then(([s, d]) => antwortVon(s, d));
    }
    auf.fetch.push(url);
    return Promise.resolve(antwort ? antwort(url, auf.fetch.length) : [200, LIVE])
      .then((r) => (r === 'netz' ? Promise.reject(new TypeError('offline')) : antwortVon(r[0], r[1])));
  };
  vm.runInContext(lies('js/sofort-kern.js'), ctx, { filename: 'js/sofort-kern.js' });
  vm.runInContext(lies('js/sofort-buchen.js'), ctx, { filename: 'js/sofort-buchen.js' });
  if (angebote !== FEHLT) ctx.amSofortAngebote = structuredClone(angebote);
  if (vertrauen !== FEHLT) ctx.amSofortVertrauen = structuredClone(vertrauen);
  const echt = ctx.amSofortBuchen.oeffnen;
  ctx.amSofortBuchen.oeffnen = (b, a) => { auf.oeffnen.push(plain(a)); return echt(b, a); };
  vm.runInContext(lies('js/sofort-seite.js'), ctx, { filename: 'js/sofort-seite.js' });
  const karten = () => liste.alle((k) => k.tagName === 'ARTICLE');
  const karte = (id) => karten().find((k) => k.getAttribute('data-angebot') === id);
  const s = {
    ctx, main, liste, auf, karten, karte,
    ids: () => karten().map((k) => k.getAttribute('data-angebot')),
    knopf: (id, tag) => karte(id).alle((k) => k.getAttribute('data-tag') === tag)[0],
    gedrueckt: () => liste.alle((k) => k.hat('sf-tag') && k.getAttribute('aria-pressed') === 'true')
      .map((k) => k.getAttribute('data-tag')),
    teil: (id, cls) => karte(id).alle((k) => k.hat(cls))[0],
    text: (id, cls) => { const t = s.teil(id, cls); return t ? t.textContent : ''; },
    form: (id) => karte(id).alle((k) => k.tagName === 'FORM')[0],
    raten: (id) => karte(id).alle((k) => k.hat('sf-rate')),
    plaus: (name) => auf.plausible.filter((p) => p[0] === name).map((p) => p[1].props),
  };
  return s;
}

// Haelt jede Antwort von /api/offers zurueck, bis der Test sie freigibt.
function halter(daten = (url) => [200, LIVE]) {
  const offen = [];
  return { offen, antwort: (url) => new Promise((ok) => offen.push({ url, los: () => ok(daten(url)) })) };
}

const ANZEIGE = (kampagne) => '?utm_source=meta&utm_medium=paid&utm_campaign=' + kampagne;
const ENDPREIS = (o) => 'CHF ' + kern.gesamt(o, 2, 0).gesamt.toFixed(2) + ' gesamt für 3 Nächte, zwei Personen, ' +
  'inklusive Frühstück, MWST und Kurtaxe';
const AB_ZEILE = 'ab CHF 594.00 gesamt für 3 Nächte, zwei Personen (nicht erstattbare Rate)';

// ---- passendesAngebot -----------------------------------------------------------

test('passendesAngebot: Praefix der Anzeige trifft ihr Angebot, klein verglichen', () => {
  assert.equal(kern.passendesAngebot(K6, 'mulin-januar-202701'), 'k6-januar');
  assert.equal(kern.passendesAngebot(K6, 'mulin-festtage-202612'), 'k6-festtage');
  assert.equal(kern.passendesAngebot(K6, 'MULIN-Januar-202701'), 'k6-januar');
  assert.equal(kern.passendesAngebot(K6, 'mulin-januar'), 'k6-januar');
});

test('passendesAngebot: unbekannt, leer, kein Praefix am Anfang oder kein Feld anzeigen ergibt null', () => {
  for (const w of ['mulin-test', '', null, undefined, 42, 'x-mulin-januar-202701', 'mulin-janua']) {
    assert.equal(kern.passendesAngebot(K6, w), null, String(w));
  }
  assert.equal(kern.passendesAngebot([OHNE], 'mulin-januar-202701'), null);
  assert.equal(kern.passendesAngebot(null, 'mulin-januar-202701'), null);
});

test('passendesAngebot: ungueltige Praefixe zaehlen nicht, das erste passende Angebot gewinnt', () => {
  const kaputt = mit(JANUAR, { id: 'kaputt', anzeigen: ['Mulin-Januar', '', 'mulin januar', 'm'.repeat(49), 7] });
  assert.equal(kern.passendesAngebot([kaputt], 'mulin-januar-202701'), null);
  assert.equal(kern.passendesAngebot([kaputt], 'm'.repeat(60)), null);
  const zwei = mit(FESTTAGE, { id: 'zwei', anzeigen: ['mulin'] });
  assert.equal(kern.passendesAngebot([zwei, JANUAR], 'mulin-januar-202701'), 'zwei');
  assert.equal(kern.passendesAngebot([JANUAR, zwei], 'mulin-januar-202701'), 'k6-januar');
});

// ---- abTag ------------------------------------------------------------------------

test('abTag: ab_anreise, wenn er ein Anreisetag ist', () => {
  assert.equal(kern.abTag(JANUAR, HEUTE), '2027-01-10');
  assert.equal(kern.abTag(FESTTAGE, HEUTE), '2026-12-20');
  assert.equal(kern.abTag(JANUAR, new Date(2026, 10, 25)), '2027-01-10');
});

test('abTag: vorbei, kein erlaubter Wochentag, gesperrt, kein Datum oder fehlend ergibt null', () => {
  assert.equal(kern.abTag(JANUAR, '2027-01-11'), null);
  assert.equal(kern.abTag(mit(JANUAR, { ab_anreise: '2027-01-12' }), HEUTE), null);
  assert.equal(kern.abTag(mit(JANUAR, { gesperrt: [{ von: '2027-01-11', bis: '2027-01-11' }] }), HEUTE), null);
  for (const t of ['2027-02-30', '10.01.2027', '', null, undefined]) {
    assert.equal(kern.abTag(mit(JANUAR, { ab_anreise: t }), HEUTE), null, String(t));
  }
  assert.equal(kern.abTag(OHNE, HEUTE), null);
  assert.equal(kern.abTag(null, HEUTE), null);
});

// ---- storno und flexOffer ---------------------------------------------------------

test('test_flexibel_nur_mit_frist_in_der_zukunft', () => {
  assert.deepEqual(kern.storno(FLEX, JETZT), { art: 'flexibel', frist: '2027-01-03', zeit: '15:00' });
  assert.equal(kern.flexOffer(OFFERS, JANUAR, JETZT), FLEX);
  // Genau auf der Frist und danach: nicht erstattbar; eine Millisekunde davor: flexibel.
  const frist = Date.parse('2027-01-03T15:00:00+01:00');
  assert.deepEqual(kern.storno(FLEX, new Date(frist)), NICHT);
  assert.deepEqual(kern.storno(FLEX, new Date(frist + 1)), NICHT);
  assert.equal(kern.storno(FLEX, new Date(frist - 1)).art, 'flexibel');
  const nein = [
    ['Frist vorbei', FLEX, new Date('2027-01-04T00:00:00+01:00')],
    ['Frist fehlt', flexMit({ cancellationFee: gebuehr({ dueDateTime: undefined }) }), JETZT],
    ['ohne cancellationFee', flexMit({ cancellationFee: undefined }), JETZT],
    ['category fehlt', flexMit({ category: undefined }), JETZT],
    ['Non-Refundable', flexMit({ category: 'Non-Refundable' }), JETZT],
    ['refundable klein', flexMit({ category: 'refundable' }), JETZT],
    ['Frist ohne Zone', flexMit({ cancellationFee: gebuehr({ dueDateTime: '2027-01-03T15:00:00' }) }), JETZT],
    ['Frist kein Datum', flexMit({ cancellationFee: gebuehr({ dueDateTime: '2027-02-30T15:00:00+01:00' }) }), JETZT],
    ['jetzt ungueltig', FLEX, new Date('kein Datum')],
    ['jetzt fehlt', FLEX, undefined],
  ];
  for (const [fall, offer, jetzt] of nein) {
    assert.deepEqual(kern.storno(offer, jetzt), NICHT, fall);
    const offers = [NONREF, offer];
    assert.equal(kern.flexOffer(offers, JANUAR, jetzt), null, fall + ': keine teurere Rate ohne Stornorecht');
  }
  assert.deepEqual(kern.storno(NONREF, JETZT), NICHT);
  assert.deepEqual(kern.storno(null, JETZT), NICHT);
});

test('storno: Frist und Uhrzeit aus den Stellen der Zeichenkette, nie umgerechnet', () => {
  const ny = flexMit({ cancellationFee: gebuehr({ dueDateTime: '2027-01-03T23:30:00-05:00' }) });
  assert.deepEqual(kern.storno(ny, JETZT), { art: 'flexibel', frist: '2027-01-03', zeit: '23:30' });
  const utc = flexMit({ cancellationFee: gebuehr({ dueDateTime: '2027-01-03T00:15:00Z' }) });
  assert.deepEqual(kern.storno(utc, JETZT), { art: 'flexibel', frist: '2027-01-03', zeit: '00:15' });
  assert.equal(kern.storno(FLEX, JETZT.getTime()).art, 'flexibel', 'jetzt als Zahl');
});

test('flexOffer: Abgleich wie waehleOffer, ohne rate_flex oder ohne passendes Offer null', () => {
  assert.equal(kern.flexOffer(OFFERS, mit(JANUAR, { rate_flex: 'MUBRIG-STANDARDBB_IBE' }), JETZT), FLEX);
  assert.equal(kern.flexOffer(OFFERS, mit(JANUAR, { rate_flex: 'standardbb_ibe' }), JETZT), FLEX);
  assert.equal(kern.flexOffer(OFFERS, OHNE, JETZT), null);
  assert.equal(kern.flexOffer(OFFERS, mit(JANUAR, { rate_flex: 'FLEXBB_IBE' }), JETZT), null);
  assert.equal(kern.flexOffer(OFFERS, mit(JANUAR, { room: 'EZ' }), JETZT), null);
  assert.equal(kern.flexOffer([NONREF], JANUAR, JETZT), null);
  assert.equal(kern.flexOffer(null, JANUAR, JETZT), null);
  assert.equal(kern.flexOffer(OFFERS, null, JETZT), null);
});

// ---- vertrauen --------------------------------------------------------------------

const bewertungMit = (felder) => ({ bewertung: Object.assign({}, VERTRAUEN.bewertung, felder), telefon: VERTRAUEN.telefon });

const T7 = 'Gäste bewerten uns mit 8,6 von 10 auf Booking.com (384 Bewertungen, Stand 25.11.2026).';
// Telefon der Seite aus der synthetischen Fixture; das echte (KONTAKT im Formular) liest der
// Test aus dem oeffentlichen Kontaktblock von index.html, wie tests/sofort-buchen.test.mjs.
const KONTAKT_TEL = /<a href="tel:([^"]+)">([^<]+)<\/a>/.exec(lies('index.html'));
const T8 = 'Fragen? Wir sind gerne für Sie da: ' + VERTRAUEN.telefon.anzeige;
const T8_FORMULAR = 'Fragen? Wir sind gerne für Sie da: ' + KONTAKT_TEL[2];
const block = (s) => s.main.kinder.find((k) => k.hat('sf-vertrauen')) || null;

test('test_alte_bewertung_verschwindet', () => {
  // Seite: der Satz steht nur mit gueltiger Bewertung vor #sofortListe, das Telefon bleibt.
  const frisch = seite();
  assert.equal(frisch.main.kinder.indexOf(block(frisch)), frisch.main.kinder.indexOf(frisch.liste) - 1);
  assert.equal(block(frisch).alle((k) => k.hat('sf-bewertung'))[0].textContent, T7);
  for (const stand of ['2026-09-25', '2026-11-26']) {
    const alt = seite({ vertrauen: bewertungMit({ stand }) });
    assert.equal(alt.main.textContent.includes('Gäste bewerten uns'), false, stand + ': Satz fehlt');
    assert.equal(block(alt).textContent, T8, stand + ': nur das Telefon');
  }

  const v = kern.vertrauen(VERTRAUEN, HEUTE);
  assert.deepEqual(v.bewertung, { wert: '8,6', von: '10', anzahl: 384, quelle: 'Booking.com', stand: '2026-11-25' });
  assert.deepEqual(v.telefon, { anzeige: '+99 99 999 99 99', tel: '+99999999999' });
  // 2026-09-26 liegt genau 60 Tage vor HEUTE, 2026-09-25 einen Tag zu weit.
  assert.notEqual(kern.vertrauen(bewertungMit({ stand: '2026-09-26' }), HEUTE).bewertung, null);
  for (const [fall, stand] of [['61 Tage alt', '2026-09-25'], ['Zukunft', '2026-11-26'], ['kein Datum', '2026-02-30'],
    ['fehlt', undefined]]) {
    const r = kern.vertrauen(bewertungMit({ stand }), HEUTE);
    assert.equal(r.bewertung, null, fall);
    assert.deepEqual(r.telefon, VERTRAUEN.telefon, fall + ': Telefon bleibt');
  }
  assert.equal(kern.vertrauen(VERTRAUEN, '2027-01-25').bewertung, null, 'derselbe Wert veraltet');
  assert.equal(kern.vertrauen(VERTRAUEN, 'kein Tag').bewertung, null, 'ohne heute kein Altersbeweis');
});

test('vertrauen: Bewertung nur mit wert, von, anzahl, quelle und stand', () => {
  for (const feld of ['wert', 'von', 'anzahl', 'quelle', 'stand']) {
    assert.equal(kern.vertrauen(bewertungMit({ [feld]: undefined }), HEUTE).bewertung, null, feld + ' fehlt');
  }
  for (const [fall, felder] of [['wert Text', { wert: 'sehr gut' }], ['anzahl 0', { anzahl: 0 }],
    ['anzahl Text', { anzahl: '384' }], ['anzahl Bruch', { anzahl: 3.5 }], ['quelle leer', { quelle: '  ' }]]) {
    assert.equal(kern.vertrauen(bewertungMit(felder), HEUTE).bewertung, null, fall);
  }
  assert.deepEqual(kern.vertrauen(undefined, HEUTE), { bewertung: null, telefon: null });
  assert.deepEqual(kern.vertrauen({}, HEUTE), { bewertung: null, telefon: null });
});

test('vertrauen: Telefon nur mit tel nach ^\\+[0-9]{8,15}$ und einer Anzeige', () => {
  const tel = (felder) => kern.vertrauen({ telefon: Object.assign({}, VERTRAUEN.telefon, felder) }, HEUTE).telefon;
  assert.deepEqual(tel({}), VERTRAUEN.telefon);
  assert.notEqual(tel({ tel: '+12345678' }), null, '8 Ziffern');
  assert.notEqual(tel({ tel: '+123456789012345' }), null, '15 Ziffern');
  for (const t of ['+1234567', '+1234567890123456', '0999999999', '+99 99 999 99 99', '+99999999999x',
    'tel:+99999999999', '', undefined, 99999999999]) {
    assert.equal(tel({ tel: t }), null, String(t));
  }
  assert.equal(tel({ anzeige: '' }), null, 'ohne Anzeige');
  assert.equal(tel({ anzeige: undefined }), null, 'Anzeige fehlt');
});

test('vertrauen auf der Seite: Telefon als tel:-Link, ohne window.amSofortVertrauen kein Block und kein Fehler', () => {
  const s = seite();
  const a = block(s).alle((k) => k.tagName === 'A')[0];
  assert.equal(a.href, 'tel:' + VERTRAUEN.telefon.tel);
  assert.equal(block(s).alle((k) => k.hat('sf-fragen'))[0].textContent, T8);
  for (const vertrauen of [FEHLT, {}, { telefon: { anzeige: '099 999 99 99', tel: '0999999999' } }]) {
    const ohne = seite({ vertrauen });
    assert.equal(block(ohne), null);
    assert.deepEqual(ohne.ids(), ['k6-festtage', 'k6-januar', 'k6-ohne-felder']);
    assert.deepEqual(ohne.auf.konsole, []);
  }
});

// ---- a) Anzeige fuehrt zum passenden Angebot ---------------------------------------

test('test_anzeige_fuehrt_zum_passenden_angebot', async () => {
  const januar = seite({ suche: ANZEIGE('mulin-januar-202701') });
  assert.deepEqual(januar.ids(), ['k6-januar', 'k6-festtage', 'k6-ohne-felder']);
  await ruhe();
  assert.deepEqual(januar.gedrueckt(), ['2027-01-10'], 'ab_anreise vorgewaehlt, ohne Klick');
  assert.equal(januar.knopf('k6-januar', '2027-01-10').getAttribute('aria-pressed'), 'true');
  assert.equal(januar.text('k6-januar', 'sf-preis'), ENDPREIS(NONREF));
  const form = januar.form('k6-januar');
  assert.ok(form, 'Formular ohne Klick');
  assert.deepEqual(form.alle((k) => k.tagName === 'INPUT').map((k) => k.getAttribute('name')),
    ['vorname', 'nachname', 'email', 'telefon']);
  assert.ok(form.textContent.includes('CHF 594.00'), 'Endpreis im Formular');
  assert.deepEqual(januar.auf.oeffnen.map((a) => [a.angebot.id, a.offer.ratePlanCode, a.anreise, a.abreise]),
    [['k6-januar', 'NONREFBB_IBE', '2027-01-10', '2027-01-13']]);
  assert.equal(januar.text('k6-januar', 'sf-hinweis'),
    'Ein Anreisetag ist vorgewählt. Sie können jeden anderen Tag antippen.');

  const festtage = seite({ suche: ANZEIGE('mulin-festtage-202612') });
  assert.deepEqual(festtage.ids(), ['k6-festtage', 'k6-januar', 'k6-ohne-felder']);
  await ruhe();
  assert.deepEqual(festtage.gedrueckt(), ['2026-12-20']);
  assert.ok(festtage.form('k6-festtage'));
  assert.equal(festtage.form('k6-januar'), undefined);

  const ohneFeld = K6.map((a) => { const b = mit(a, {}); delete b.anzeigen; return b; });
  for (const [fall, opts] of [['ohne utm_campaign', {}], ['unbekannt', { suche: ANZEIGE('mulin-test') }],
    ['ohne anzeigen', { suche: ANZEIGE('mulin-januar-202701'), angebote: ohneFeld }]]) {
    const s = seite(opts);
    assert.deepEqual(s.ids(), ['k6-festtage', 'k6-januar', 'k6-ohne-felder'], fall + ': Dateireihenfolge');
    await ruhe();
    assert.deepEqual(s.gedrueckt(), [], fall + ': nichts vorgewaehlt');
    assert.equal(s.liste.alle((k) => k.tagName === 'FORM').length, 0, fall + ': kein Formular');
    assert.deepEqual(s.auf.oeffnen, [], fall);
  }
});

test('Vorauswahl bei ausgebucht: der naechste Tag, hoechstens drei Abrufe, nie amMeta.event', async () => {
  const voll = (tage) => (url) => (tage.includes(tagVon(url)) ? [200, { offers: [] }] : [200, LIVE]);
  const zwei = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: voll(['2027-01-10', '2027-01-11']) });
  await ruhe(); await ruhe();
  const januarAbrufe = (s) => s.auf.fetch.filter((u) => ['2027-01-10', '2027-01-11', '2027-01-17', '2027-01-18']
    .includes(tagVon(u)));
  assert.deepEqual(januarAbrufe(zwei).map(tagVon), ['2027-01-10', '2027-01-11', '2027-01-17']);
  assert.deepEqual(zwei.gedrueckt(), ['2027-01-17']);
  assert.equal(zwei.knopf('k6-januar', '2027-01-10').disabled, true);
  assert.equal(zwei.text('k6-januar', 'sf-ab'), '', 'Bezugstag ausgebucht: keine ab-Zeile');
  assert.deepEqual(zwei.auf.meta, [], 'Vorauswahl ruft amMeta.event nie');
  assert.deepEqual(zwei.plaus('sofort_vorauswahl'), [{ angebot: 'k6-januar', step: 'preis' }]);
  assert.deepEqual(zwei.plaus('sofort_datum'), []);

  const drei = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: voll(['2027-01-10', '2027-01-11', '2027-01-17']) });
  await ruhe(); await ruhe();
  assert.equal(januarAbrufe(drei).length, 3, 'danach kein vierter Abruf');
  assert.deepEqual(drei.gedrueckt(), [], 'keine Vorauswahl');
  assert.equal(drei.text('k6-januar', 'sf-hinweis'), '', 'kein Fehlertext');
  assert.equal(drei.form('k6-januar'), undefined);
  assert.deepEqual(drei.plaus('sofort_vorauswahl'), [{ angebot: 'k6-januar', step: 'ausgebucht' }]);
  assert.deepEqual(drei.auf.meta, []);
});

test('Vorauswahl: ein Tipp, waehrend sie laedt, gewinnt (genau ein oeffnen fuer den getippten Tag)', async () => {
  const h = halter();
  const s = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: h.antwort });
  s.knopf('k6-januar', '2027-01-11').click();
  assert.equal(h.offen.length, 3, 'Vorauswahl januar, ab-Zeile festtage, Tipp');
  const [vor, tipp] = ['2027-01-10', '2027-01-11'].map((t) => h.offen.find((o) => tagVon(o.url) === t));
  vor.los();
  await ruhe();
  assert.deepEqual(s.auf.oeffnen, [], 'die Vorauswahl zeigt nach dem Tipp nichts mehr');
  assert.equal(s.text('k6-januar', 'sf-ab'), AB_ZEILE, 'die ab-Zeile kommt trotzdem');
  tipp.los();
  await ruhe();
  assert.deepEqual(s.auf.oeffnen.map((a) => a.anreise), ['2027-01-11']);
  assert.deepEqual(s.gedrueckt(), ['2027-01-11']);
  assert.deepEqual(s.plaus('sofort_vorauswahl'), []);
  assert.deepEqual(s.plaus('sofort_datum'), [{ angebot: 'k6-januar', step: 'preis' }]);
  assert.equal(s.auf.meta.length, 1, 'select_offer nur fuer den Tipp');
});

// ---- b) ab-Preis nur aus der Live-Antwort -----------------------------------------

test('test_ab_preis_nur_aus_der_live_antwort', async () => {
  const s = seite();
  await ruhe();
  assert.equal(AB_ZEILE, 'ab ' + ENDPREIS(NONREF).replace(', inklusive Frühstück, MWST und Kurtaxe', '') +
    ' (nicht erstattbare Rate)');
  assert.equal(s.text('k6-festtage', 'sf-ab'), AB_ZEILE);
  assert.equal(s.text('k6-januar', 'sf-ab'), AB_ZEILE);
  assert.equal(s.text('k6-ohne-felder', 'sf-ab'), '', 'ohne ab_anreise keine Zeile');
  assert.deepEqual(s.auf.fetch.map(tagVon), ['2026-12-20', '2027-01-10'], 'je Karte mit abTag ein Abruf');
  const ohneBetrag = { offers: [mit(NONREF, { totalGrossAmount: undefined }), FLEX] };
  const faelle = [['nicht erreichbar', () => 'netz'], ['Status 503', () => [503, { error: 'x' }]],
    ['kein Offer', () => [200, { offers: [] }]], ['kein Betrag', () => [200, ohneBetrag]],
    ['keine Antwort', () => [200, null]]];
  for (const [fall, erste] of faelle) {
    const f = seite({ antwort: (url, nr) => (nr <= 2 ? erste() : [200, LIVE]) });
    await ruhe();
    for (const id of ['k6-festtage', 'k6-januar']) assert.equal(f.text(id, 'sf-ab'), '', fall + ': keine ab-Zeile');
    f.knopf('k6-januar', '2027-01-10').click();
    await ruhe();
    assert.equal(f.text('k6-januar', 'sf-preis'), ENDPREIS(NONREF), fall + ': die Karte bleibt bedienbar');
  }
  for (const ab of ['2027-01-12', '2026-11-01', 'bald']) {
    const f = seite({ angebote: [mit(JANUAR, { ab_anreise: ab })] });
    await ruhe();
    assert.equal(f.text('k6-januar', 'sf-ab'), '', ab + ': kein gueltiges ab_anreise');
    assert.deepEqual(f.auf.fetch, [], ab + ': kein Abruf');
  }
  // Betrag wie 594.00 (kein Datum wie 21.11.2026) oder CHF mit Zahl; in Daten auch kein Preisfeld.
  const BETRAG = /(?<![\d.])\d+\.\d\d(?![\d.])|CHF\s*\d/;
  const FELD = /["']?(preis|betrag|amount|ab_preis)["']?\s*:/i;
  const ohneKommentar = (p) => lies(p).replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  assert.match('x 594.00 y', BETRAG, 'Gegenprobe');
  assert.doesNotMatch('Stand 21.11.2026', BETRAG, 'Gegenprobe Datum');
  assert.doesNotMatch(ohneKommentar('js/sofort-seite.js'), BETRAG, 'kein Betrag in js/sofort-seite.js');
  for (const p of ['tests/fixtures/sofort-k6-angebote.json', 'js/sofort-angebote.js']) {
    assert.doesNotMatch(ohneKommentar(p), BETRAG, 'kein Betrag in ' + p);
    assert.doesNotMatch(ohneKommentar(p), FELD, 'kein Preisfeld in ' + p);
  }
});

test('nicht blockierend: Karten vor jeder Antwort, je Karte hoechstens ein Abruf, ein Tipp laedt frisch', async () => {
  const h = halter();
  const s = seite({ antwort: h.antwort });
  assert.deepEqual(s.ids(), ['k6-festtage', 'k6-januar', 'k6-ohne-felder'], 'Karten stehen vor jeder Antwort');
  assert.ok(s.knopf('k6-januar', '2027-01-10'), 'Anreisetage stehen');
  assert.deepEqual(h.offen.map((o) => tagVon(o.url)), ['2026-12-20', '2027-01-10']);
  h.offen.forEach((o) => o.los());
  await ruhe();
  s.knopf('k6-januar', '2027-01-10').click();
  assert.deepEqual(h.offen.map((o) => tagVon(o.url)), ['2026-12-20', '2027-01-10', '2027-01-10'], 'Tipp laedt frisch');
  const mitAnzeige = halter();
  const p = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: mitAnzeige.antwort });
  assert.equal(p.karten().length, 3);
  assert.deepEqual(mitAnzeige.offen.map((o) => tagVon(o.url)).sort(), ['2026-12-20', '2027-01-10'],
    'die Vorauswahl nutzt den Abruf der ab-Zeile');
});

// ---- d) Ratenwahl in Seite und Formular --------------------------------------------

const T4 = 'Keine kostenlose Stornierung: bei einer Stornierung wird der Aufenthalt verrechnet.';
const T5 = 'Kostenlos stornierbar bis 3. Januar 2027, 15:00 Uhr. Danach wird der Aufenthalt verrechnet.';
const TESTGAST = { vorname: 'Test', nachname: 'Gast', email: 'gast@example.com', telefon: '000 000 00 00' };
const felder = (form) => Object.fromEntries(form.alle((k) => k.tagName === 'INPUT').map((k) => [k.getAttribute('name'), k]));
const klasse = (knoten, cls) => knoten.alle((k) => k.hat(cls))[0];

async function getippt(opts = {}) {
  const s = seite(opts);
  await ruhe();
  s.knopf('k6-januar', '2027-01-10').click();
  await ruhe();
  return s;
}

test('Ratenwahl: zwei Knoepfe, flexibel zuerst, nicht erstattbar vorgewaehlt, Betrag, Mehrpreis und Stornosatz', async () => {
  const s = await getippt();
  const [flex, nonref] = s.raten('k6-januar');
  assert.equal(s.text('k6-januar', 'sf-wahl').startsWith('Rate wählen'), true);
  assert.equal(nonref.getAttribute('aria-pressed'), 'true');
  assert.equal(flex.getAttribute('aria-pressed'), 'false');
  const g = [NONREF, FLEX].map((o) => kern.gesamt(o, 2, 0).gesamt);
  assert.deepEqual(g, [594, 630]);
  assert.equal(Math.round((g[1] - g[0]) * 100) / 100, 36);
  assert.equal(klasse(nonref, 'sf-rate-name').textContent, 'Nicht erstattbar, CHF 594.00');
  assert.equal(klasse(nonref, 'sf-rate-satz').textContent, T4);
  assert.equal(klasse(flex, 'sf-rate-name').textContent, 'Flexibel, CHF 630.00 (CHF 36.00 mehr)');
  assert.equal(klasse(flex, 'sf-rate-satz').textContent, T5, 'Frist aus den Stellen, auch unter TZ ' + process.env.TZ);
  assert.equal(s.text('k6-januar', 'sf-preis'), ENDPREIS(NONREF));
  assert.equal(nonref.type, 'button');
});

test('Ratenwechsel: Preiszeile 630.00, genau ein weiteres oeffnen, POST-Body mit dem flexiblen Plan', async () => {
  const s = await getippt();
  const f = felder(s.form('k6-januar'));
  for (const [k, v] of Object.entries(TESTGAST)) f[k].value = v;
  const [flex, nonref] = s.raten('k6-januar');
  flex.click();
  assert.equal(s.text('k6-januar', 'sf-preis'), ENDPREIS(FLEX));
  assert.equal(flex.getAttribute('aria-pressed'), 'true');
  assert.equal(nonref.getAttribute('aria-pressed'), 'false');
  assert.equal(s.auf.oeffnen.length, 2);
  assert.deepEqual(Object.keys(s.auf.oeffnen[1]).sort(), ['abreise', 'angebot', 'anreise', 'erwachsene', 'kinder', 'offer']);
  assert.deepEqual(s.auf.oeffnen[1], mit(s.auf.oeffnen[0], { offer: plain(FLEX) }));
  flex.click();
  assert.equal(s.auf.oeffnen.length, 2, 'die gewaehlte Rate nochmals tippen oeffnet nichts');
  const form = s.form('k6-januar');
  const neu = felder(form);
  assert.deepEqual(Object.fromEntries(Object.entries(neu).map(([k, v]) => [k, v.value])), TESTGAST,
    'Angaben bleiben beim Ratenwechsel stehen');
  assert.equal(klasse(form, 'sofort-buchen-storno').textContent, T5);
  assert.ok(form.textContent.includes('CHF 630.00'));
  form.ausloesen('submit');
  await ruhe();
  assert.equal(s.auf.posts.length, 1);
  assert.equal(s.auf.posts[0].ratePlanId, 'MUBRIG-STANDARDBB_IBE-DBRB');
  assert.equal(s.auf.posts[0].totalAmount, 610.8);
  assert.equal(s.auf.posts[0].cityTax, 19.2);
  assert.equal(s.auf.posts[0].booker.email, 'gast@example.com');
  assert.deepEqual(s.auf.meta, [['select_offer', { total_price: 594, currency: 'CHF' }],
    ['begin_checkout', { total_price: 630, currency: 'CHF' }], ['booking_confirmed', {}]]);
  assert.deepEqual(s.auf.nav, [ZAHLUNGSLINK]);
  assert.deepEqual(s.auf.konsole, []);
});

test('ohne rate_flex oder ohne flexOffer keine Ratenwahl, aber der Stornosatz der einen Rate', async () => {
  const ohneFlex = K6.map((a) => { const b = mit(a, {}); delete b.rate_flex; return b; });
  const vorbei = { offers: [NONREF, flexMit({ cancellationFee: gebuehr({ dueDateTime: '2026-11-01T15:00:00+01:00' }) })] };
  for (const [fall, opts] of [['ohne rate_flex', { angebote: ohneFlex }],
    ['Frist vorbei', { antwort: () => [200, vorbei] }], ['kein flexibles Offer', { antwort: () => [200, { offers: [NONREF] }] }]]) {
    const s = await getippt(opts);
    assert.equal(s.raten('k6-januar').length, 0, fall + ': keine Knoepfe');
    assert.equal(s.text('k6-januar', 'sf-storno'), T4, fall + ': Stornosatz der einen Rate');
    assert.equal(klasse(s.form('k6-januar'), 'sofort-buchen-storno').textContent, T4, fall + ': im Formular');
    assert.equal(s.auf.oeffnen.length, 1, fall);
  }
});

test('Formular: Stornosatz unter dem Gesamtpreis, Zeile Fragen mit dem Telefon aus KONTAKT als tel:-Link', async () => {
  const s = await getippt();
  const form = s.form('k6-januar');
  const kinder = form.kinder.map((k) => k.className);
  assert.equal(kinder.indexOf('sofort-buchen-storno'), kinder.indexOf('sofort-buchen-preis') + 1);
  assert.equal(klasse(form, 'sofort-buchen-storno').textContent, T4);
  const fragen = klasse(form, 'sofort-buchen-fragen');
  assert.equal(fragen.textContent, T8_FORMULAR);
  assert.equal(fragen.alle((k) => k.tagName === 'A')[0].getAttribute('href'), 'tel:' + KONTAKT_TEL[1]);
  assert.ok(lies('js/sofort-buchen.js').includes("telefon: '" + KONTAKT_TEL[2] + "', tel: '" + KONTAKT_TEL[1] + "'"),
    'KONTAKT im Formular wie index.html');
});

// ---- f) Messung: Plausible je Schritt, nur angebot und step ------------------------

function merkmaleSauber(s) {
  const verboten = Object.values(TESTGAST).concat(['mulin-januar-202701', 'meta', 'paid']);
  for (const [name, opts] of s.auf.plausible) {
    assert.deepEqual(Object.keys(opts), ['props'], name);
    assert.deepEqual(Object.keys(opts.props).sort(), ['angebot', 'step'], name + ': genau angebot und step');
    for (const v of Object.values(opts.props)) assert.equal(verboten.includes(v), false, name + ': ' + v);
  }
}

test('Messung: sofort_formular einmal je Seitenaufruf, sofort_rate, sofort_absenden und sofort_gebucht mit der Rate', async () => {
  const s = seite({ suche: ANZEIGE('mulin-januar-202701') });
  await ruhe();
  let f = felder(s.form('k6-januar'));
  f.vorname.ausloesen('focus');
  f.email.ausloesen('focus');
  s.raten('k6-januar')[0].click();
  f = felder(s.form('k6-januar'));
  f.nachname.ausloesen('focus');
  s.form('k6-januar').ausloesen('submit');
  for (const [k, v] of Object.entries(TESTGAST)) f[k].value = v;
  s.form('k6-januar').ausloesen('submit');
  await ruhe();
  const id = 'k6-januar';
  assert.deepEqual(s.auf.plausible.filter((p) => p[0] !== 'sofort_ansicht').map((p) => [p[0], p[1].props.step]), [
    ['sofort_vorauswahl', 'preis'], ['sofort_formular', 'nicht_erstattbar'], ['sofort_rate', 'flexibel'],
    ['sofort_fehler', 'pflicht'], ['sofort_absenden', 'flexibel'], ['sofort_gebucht', 'flexibel']]);
  assert.ok(s.auf.plausible.filter((p) => p[0] !== 'sofort_ansicht').every((p) => p[1].props.angebot === id));
  assert.deepEqual(s.plaus('sofort_ansicht').map((p) => p.angebot), ['k6-januar', 'k6-festtage', 'k6-ohne-felder']);
  merkmaleSauber(s);
  assert.deepEqual(s.auf.meta.map((m) => m[0]), ['begin_checkout', 'booking_confirmed'], 'Vorauswahl ohne select_offer');
});

test('Messung: sofort_fehler mit 409, 429, fehler und ohne_ziel; sofort_datum nach dem Tipp unveraendert', async () => {
  const faelle = [['409', [409, { error: 'x' }], ['sofort_fehler', '409']],
    ['429', [429, { error: 'x' }], ['sofort_fehler', '429']],
    ['500', [500, { error: 'x' }], ['sofort_fehler', 'fehler']],
    ['http', [201, { success: true, paymentLink: 'http://eu.adyen.link/PLTESTMOCK' }], ['sofort_gebucht', 'nicht_erstattbar'],
      ['sofort_fehler', 'ohne_ziel']]];
  for (const [fall, antwort, ...erwartet] of faelle) {
    const s = await getippt({ post: () => antwort });
    const f = felder(s.form('k6-januar'));
    for (const [k, v] of Object.entries(TESTGAST)) f[k].value = v;
    s.form('k6-januar').ausloesen('submit');
    await ruhe();
    const nach = s.auf.plausible.filter((p) => !['sofort_ansicht', 'sofort_datum'].includes(p[0]));
    assert.deepEqual(nach.map((p) => [p[0], p[1].props.step]), [['sofort_absenden', 'nicht_erstattbar'], ...erwartet], fall);
    assert.deepEqual(s.plaus('sofort_datum'), [{ angebot: 'k6-januar', step: 'preis' }], fall);
    assert.deepEqual(s.auf.nav, [], fall + ': keine Navigation');
    merkmaleSauber(s);
  }
});

// Klickpfad-Test 18.12.2026, Befund K2: im ersten Bildschirm am Telefon stand kein Preis,
// die erste ab-Zeile lag bei 812 px unter dem Einwilligungsbanner. Dieselbe Zeile der ersten
// Karte steht deshalb zusaetzlich unter der Einleitung, vor Bewertung und Telefon.
const kopfAb = (s) => s.main.kinder.find((k) => k.hat('sf-kopfab')) || null;

test('erster Bildschirm: ab-Zeile der ersten Karte unter der Einleitung, vor dem Vertrauensblock', async () => {
  const s = seite();
  await ruhe();
  const kopf = kopfAb(s);
  assert.ok(kopf, 'Zeile da');
  assert.equal(kopf.textContent, FESTTAGE.titel + ': ' + AB_ZEILE);
  assert.ok(s.main.kinder.indexOf(kopf) < s.main.kinder.indexOf(block(s)), 'vor Bewertung und Telefon');
  assert.ok(s.main.kinder.indexOf(kopf) < s.main.kinder.indexOf(s.liste), 'vor den Karten');
  assert.equal(s.text('k6-festtage', 'sf-ab'), AB_ZEILE, 'die Karte behaelt ihre Zeile');
  // Anzeige Januar: deren Karte steht zuerst, also auch ihre Zeile oben.
  const j = seite({ suche: ANZEIGE('mulin-januar-202701') });
  await ruhe();
  assert.equal(kopfAb(j).textContent, JANUAR.titel + ': ' + AB_ZEILE);
  assert.equal(j.main.kinder.filter((k) => k.hat('sf-kopfab')).length, 1, 'genau eine Zeile');
});

test('erster Bildschirm: ohne Live-Preis bleibt die Zeile leer, ohne Karten gibt es keine', async () => {
  const f = seite({ antwort: () => 'netz' });
  await ruhe();
  assert.equal(kopfAb(f).textContent, '');
  const ohneAb = seite({ angebote: [OHNE] });
  await ruhe();
  assert.equal(kopfAb(ohneAb).textContent, '', 'erste Karte ohne ab_anreise');
  const leer = seite({ angebote: [] });
  await ruhe();
  assert.equal(kopfAb(leer), null);
  assert.match(lies('css/sofort.css'), /\.sf-kopfab:empty/, 'leer unsichtbar');
});

// Bauplan mulin-zahlung-eingebettet: ohne die Weitergabe weiss das Formular nie, dass der Gast in der
// Seite bezahlen kann. Fehlt das Feld, bleibt die Auswahl nach Kontrakt, wie sie war.
test('das Feld zahlung der Angebotsantwort reist mit, vorgewaehlt, nach der Ratenwahl und ohne Ratenwahl', async () => {
  const ohneFlex = { ...LIVE, offers: LIVE.offers.filter((o) => o.category === 'Non-Refundable') };
  for (const zahlung of ['drin', undefined]) {
    const mitFeld = (d) => (zahlung ? { ...d, zahlung } : d);
    const s = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: () => [200, mitFeld(LIVE)] });
    await ruhe();
    s.raten('k6-januar').find((k) => k.getAttribute('aria-pressed') === 'false').click();
    const t = seite({ suche: ANZEIGE('mulin-januar-202701'), antwort: () => [200, mitFeld(ohneFlex)] });
    await ruhe();
    assert.deepEqual([s.auf.oeffnen.length, t.auf.oeffnen.length], [2, 1]);
    for (const a of [...s.auf.oeffnen, ...t.auf.oeffnen]) assert.deepEqual(['zahlung' in a, a.zahlung], [!!zahlung, zahlung]);
  }
});

test('statisch: ES5, kein fbq, kein Gedankenstrich und kein scharfes s, hoechstens 500 Zeilen je Produktivdatei', () => {
  for (const p of ['js/sofort-kern.js', 'js/sofort-seite.js', 'js/sofort-buchen.js', 'css/sofort.css']) {
    const roh = lies(p);
    assert.doesNotMatch(roh, /[\u2014\u00df]/, p);
    assert.ok(roh.split('\n').length <= 500, p + ': ' + roh.split('\n').length + ' Zeilen');
    if (!p.endsWith('.js')) continue;
    const code = roh.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    assert.doesNotMatch(code, /\blet\s|\bconst\s|=>|`|\bclass\s/, p + ': ES5');
    assert.doesNotMatch(code, /fbq/, p + ': kein fbq');
  }
});

// ---- Befund E1 der Verdrahtung: ein Buchungsversuch je Seitenaufruf -----------------

const OHNE_ZIEL = [201, { success: true, paymentLink: 'http://eu.adyen.link/PLTESTMOCK' }];
const EINGEGANGEN = 'Ihre Reservierung ist eingegangen';

function absenden(s) {
  const form = s.form('k6-januar');
  const f = felder(form);
  for (const [k, v] of Object.entries(TESTGAST)) f[k].value = v;
  form.ausloesen('submit');
  return form;
}

test('test_ein_buchungsversuch_je_seite', async (t) => {
  await t.test('a) Ratenwechsel nach 201 ohne nutzbares Zahlungsziel', async () => {
    const a = await getippt({ post: () => OHNE_ZIEL });
    absenden(a);
    await ruhe();
    a.raten('k6-januar')[1].click();
    const neu = absenden(a);
    await ruhe();
    assert.equal(a.auf.posts.length, 1, 'genau ein POST');
    assert.equal(neu.alle((k) => k.tagName === 'BUTTON')[0].disabled, true, 'Knopf gesperrt');
    assert.ok(klasse(neu, 'sofort-buchen-hinweis').textContent.includes(EINGEGANGEN), 'Hinweis zur Reservierung');
  });
  await t.test('b) Ratenwechsel, waehrend der POST laeuft; die Antwort gilt dem neuen Formular', async () => {
    let los;
    const b = await getippt({ post: () => new Promise((ok) => { los = () => ok([201, { success: true, paymentLink: ZAHLUNGSLINK }]); }) });
    absenden(b);
    b.raten('k6-januar')[1].click();
    const neu = absenden(b);
    const knopf = neu.alle((k) => k.tagName === 'BUTTON')[0];
    assert.equal(b.auf.posts.length, 1, 'genau ein POST');
    assert.equal(knopf.disabled, true);
    assert.equal(knopf.textContent, 'Wird gebucht ...');
    los();
    await ruhe();
    assert.equal(b.auf.posts.length, 1);
    assert.deepEqual(b.auf.nav, [ZAHLUNGSLINK]);
    assert.equal(knopf.textContent, 'Weiter zur Zahlung ...');
  });
  await t.test('c) Tagestipp nach 201 ohne nutzbares Zahlungsziel', async () => {
    const c = await getippt({ post: () => OHNE_ZIEL });
    absenden(c);
    await ruhe();
    c.knopf('k6-januar', '2027-01-11').click();
    await ruhe();
    const neu = absenden(c);
    await ruhe();
    assert.equal(c.auf.posts.length, 1, 'genau ein POST');
    assert.ok(klasse(neu, 'sofort-buchen-hinweis').textContent.includes(EINGEGANGEN), 'Hinweis zur Reservierung');
  });
});

test('nach 409, 429 oder Fehler darf ein neu geoeffnetes Formular wieder buchen (wie bisher)', async () => {
  for (const antwort of [[409, { error: 'x' }], [429, { error: 'x' }], [500, { error: 'x' }]]) {
    let nr = 0;
    const s = await getippt({ post: () => (++nr === 1 ? antwort : [201, { success: true, paymentLink: ZAHLUNGSLINK }]) });
    absenden(s);
    await ruhe();
    s.knopf('k6-januar', '2027-01-11').click();
    await ruhe();
    const neu = absenden(s);
    await ruhe();
    assert.equal(s.auf.posts.length, 2, antwort[0] + ': neuer Tag, neuer Versuch');
    assert.equal(s.auf.posts[1].arrival, '2027-01-11', antwort[0]);
    assert.deepEqual(s.auf.nav, [ZAHLUNGSLINK], antwort[0]);
    assert.equal(neu.alle((k) => k.tagName === 'BUTTON')[0].textContent, 'Weiter zur Zahlung ...', antwort[0]);
  }
});
