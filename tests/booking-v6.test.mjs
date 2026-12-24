// V6 aus docs/research/buchungsstrecke-stresstest-2026-12-17.md (amanthos-platform), Mulin:
// Befund 7 Zurueck-Taste, 8 Doppeltipp auf Suchen, 9 Tastatur und Vorleser, 12 Kleinkram.
// Ohne Browser wie booking-v5.test.mjs: Funktionen aus js/booking.js geschnitten.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');
const SRC = lies('js/booking.js');
const INDEX = lies('index.html');
const LOCALES = { de: JSON.parse(lies('locales/de.json')), en: JSON.parse(lies('locales/en.json')) };

function schneide(name) {
  const start = SRC.indexOf('\nfunction ' + name + '(');
  assert.ok(start >= 0, 'function ' + name + ' fehlt in js/booking.js');
  let i = SRC.indexOf('{', start);
  let tiefe = 0;
  let quote = null;
  for (; i < SRC.length; i++) {
    const ch = SRC[i];
    if (quote) {
      if (ch === '\\') i++;
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === '{') tiefe++;
    else if (ch === '}' && --tiefe === 0) return SRC.slice(start + 1, i + 1);
  }
  throw new Error('Ende von ' + name + ' nicht gefunden');
}

function variable(name) {
  const start = SRC.indexOf('\nvar ' + name + ' = ');
  assert.ok(start >= 0, 'var ' + name + ' fehlt');
  const ende = SRC.indexOf(';\n', start);
  return SRC.slice(start + 1, ende + 1);
}

function t(sprache) {
  return (key) => {
    const [bereich, k] = key.split('.');
    const v = LOCALES[sprache][bereich] && LOCALES[sprache][bereich][k];
    return v === undefined ? key : v;
  };
}

// ---------- Befund 8: Doppeltipp ----------
function sucheUmgebung() {
  const aufrufe = [];
  const gerendert = [];
  const el = () => ({ style: {}, innerHTML: '', scrollIntoView() {}, appendChild() {}, querySelector: () => null });
  const ctx = {
    API_BASE: '', searchParams: {}, selectedOffer: null, gastAnfrage: 0, gastDienst: false, deepLink: null, wieder: null,
    bookingSection: el(), offersGrid: el(), offersLoading: el(), guestForm: el(), bookingStatus: el(),
    gastVergessen() {}, showSkeletonCards() {}, setTimeout() {}, gtmPush() {}, traegtGast: () => false,
    normalizeOffer: (o) => o, soldOutMicrodata: () => '', schrittMerken() {}, console: { error() {} },
    renderOffers: (d) => gerendert.push(d.tag),
    AbortController: class { constructor() { this.signal = { abgebrochen: false }; } abort() { this.signal.abgebrochen = true; } },
    fetch(url, opts) {
      let erledigen;
      const p = new Promise((r) => { erledigen = r; });
      aufrufe.push({ url, opts, antworte: (tag) => erledigen({ ok: true, json: () => ({ offers: [{}], tag }) }) });
      return p;
    },
  };
  vm.createContext(ctx);
  vm.runInContext(variable('offersLauf') + ['offersQuery', 'offersLaeuft', 'fetchOffers'].map(schneide).join('\n'), ctx);
  return { ctx, aufrufe, gerendert };
}

const ruhe = () => new Promise((r) => setTimeout(r, 0));

test('Doppeltipp: dieselbe Suche laeuft nur einmal', async () => {
  const { ctx, aufrufe, gerendert } = sucheUmgebung();
  ctx.searchParams = { arrival: '2027-01-15', departure: '2027-01-17', adults: '2' };
  ctx.fetchOffers();
  ctx.fetchOffers();
  ctx.fetchOffers();
  assert.equal(aufrufe.length, 1);
  assert.equal(ctx.offersLaeuft(ctx.searchParams), true);
  aufrufe[0].antworte('a');
  await ruhe(); await ruhe();
  assert.deepEqual(gerendert, ['a']);
  // Danach ist eine neue Suche mit denselben Werten wieder erlaubt.
  assert.equal(ctx.offersLaeuft(ctx.searchParams), false);
  ctx.fetchOffers();
  assert.equal(aufrufe.length, 2);
});

test('andere Werte: laufende Suche abgebrochen, nur die letzte Antwort zaehlt', async () => {
  const { ctx, aufrufe, gerendert } = sucheUmgebung();
  ctx.searchParams = { arrival: '2027-01-15', departure: '2027-01-17', adults: '2' };
  ctx.fetchOffers();
  ctx.searchParams = { arrival: '2027-01-15', departure: '2027-01-18', adults: '2' };
  ctx.fetchOffers();
  assert.equal(aufrufe.length, 2);
  assert.equal(aufrufe[0].opts.signal.abgebrochen, true);
  aufrufe[1].antworte('neu');
  aufrufe[0].antworte('alt');
  await ruhe(); await ruhe();
  assert.deepEqual(gerendert, ['neu']);
});

test('Klick auf Suchen zaehlt keine zweite Suche in der Auswertung', () => {
  const klick = SRC.slice(SRC.indexOf("searchBtn.addEventListener('click'"));
  const halt = klick.indexOf('if (offersLaeuft(searchParams)) return;');
  assert.ok(halt > 0 && halt < klick.indexOf("gtmPush('search_availability'"));
});

// ---------- Befund 7: Zurueck-Taste ----------
function verlauf() {
  const log = [];
  const h = {
    state: null,
    pushState(s) { log.push('push:' + s.amBuchung); h.state = s; },
    replaceState(s) { log.push('replace:' + s.amBuchung); h.state = s; },
  };
  return { h, log };
}

test('Verlauf: Angebote und Formular werden eigene Eintraege, nach der Buchung nichts mehr', () => {
  const { h, log } = verlauf();
  const ctx = { window: { history: h }, buchungGesendet: false };
  vm.createContext(ctx);
  vm.runInContext(schneide('schrittMerken'), ctx);
  ctx.schrittMerken('angebote');
  ctx.schrittMerken('angebote');
  ctx.schrittMerken('formular');
  ctx.schrittMerken('formular');
  ctx.schrittMerken('angebote'); // neue Suche aus dem Formular
  ctx.buchungGesendet = true;
  ctx.schrittMerken('formular');
  assert.deepEqual(log, ['push:angebote', 'push:formular', 'replace:angebote']);
});

function wiederherstellen() {
  const sichtbar = (d) => ({ style: { display: d } });
  const karten = [{ i: 0, sel: false }, { i: 1, sel: false }];
  const ctx = {
    buchungGesendet: false,
    bookingSection: sichtbar('none'),
    guestForm: sichtbar('none'),
    offersGrid: {
      querySelector: () => ({}),
      querySelectorAll: () => karten.map((k) => ({
        getAttribute: () => String(k.i),
        classList: { toggle: (_c, an) => { k.sel = an; } },
      })),
    },
    currentOffers: ['a', 'b'],
    selectedOffer: 'b',
    gezeigt: [],
    window: { location: { hash: '#booking' } },
    document: { getElementById: () => ({ id: 'bookingBar' }) },
    schrittZeigen(el) { ctx.gezeigt.push(el === ctx.guestForm ? 'formular' : el === ctx.bookingSection ? 'angebote' : 'suche'); },
  };
  vm.createContext(ctx);
  vm.runInContext(['kartenMarkieren', 'schrittWiederherstellen'].map(schneide).join('\n'), ctx);
  return { ctx, karten };
}

test('Zurueck und Vor: Formular, Angebote, Suchleiste, ohne Neuladen', () => {
  const { ctx, karten } = wiederherstellen();
  ctx.schrittWiederherstellen('formular');
  assert.equal(ctx.guestForm.style.display, 'block');
  assert.deepEqual(karten.map((k) => k.sel), [false, true]);
  ctx.schrittWiederherstellen('angebote');
  assert.equal(ctx.guestForm.style.display, 'none');
  assert.equal(ctx.bookingSection.style.display, 'block');
  assert.deepEqual(karten.map((k) => k.sel), [false, false]);
  ctx.schrittWiederherstellen(undefined);
  assert.deepEqual(ctx.gezeigt, ['formular', 'angebote', 'suche']);
  // Die Auswahl bleibt erhalten, Vor zeigt das Formular wieder.
  ctx.schrittWiederherstellen('formular');
  assert.equal(ctx.guestForm.style.display, 'block');
});

test('Zurueck nach abgesendeter Buchung oeffnet kein Formular', () => {
  const { ctx } = wiederherstellen();
  ctx.buchungGesendet = true;
  ctx.schrittWiederherstellen('formular');
  assert.equal(ctx.guestForm.style.display, 'none');
  assert.deepEqual(ctx.gezeigt, []);
  const erfolg = SRC.slice(SRC.indexOf('if (data.success) {'));
  assert.ok(erfolg.indexOf('buchungGesendet = true;') < erfolg.indexOf("gtmPush('booking_confirmed'"));
});

test('Sprung zu einem anderen Abschnitt bleibt beim Browser', () => {
  const { ctx } = wiederherstellen();
  ctx.window.location.hash = '#rooms';
  ctx.guestForm.style.display = 'block';
  ctx.schrittWiederherstellen(undefined);
  assert.equal(ctx.guestForm.style.display, 'block');
  assert.deepEqual(ctx.gezeigt, []);
});

test('Verdrahtung: Verlauf, Abbrechen, Formularanfang statt Mitte', () => {
  assert.match(SRC, /window\.addEventListener\('popstate'/);
  assert.match(SRC, /renderOffers\(data\);\n    schrittMerken\('angebote'\);/);
  // Geaendert mit dem Klickpfad-Fix (18.12., Befund K1): ein Tipp fuehrt weiter an den
  // Formularanfang, die Vorauswahl aus dem Direktlink zeigt die gewaehlte Karte; das Verhalten
  // beider Wege prueft tests/booking-direktlink.test.mjs.
  assert.match(SRC, /schrittMerken\('formular'\);\n[\s\S]{0,600}?schrittZeigen\(karte \|\| guestForm\);/);
  assert.ok(!SRC.includes("guestForm.scrollIntoView({ behavior: 'smooth', block: 'center' })"));
  const abbrechen = SRC.slice(SRC.indexOf("cancelBtn.addEventListener('click'"));
  assert.match(abbrechen.slice(0, 600), /amBuchung === 'formular'\) \{ try \{ window\.history\.back\(\);/);
});

// ---------- Befund 9: Tastatur und Vorleser ----------
function kalenderTag(sprache) {
  const ctx = { window: { getLang: () => sprache } };
  vm.createContext(ctx);
  vm.runInContext(['getLocaleTag', 'getMonthShort', 'getDayName', 'fmtDate', 'tagLabel'].map(schneide).join('\n'), ctx);
  return ctx.tagLabel;
}

test('Kalendertage tragen das volle Datum fuer Vorleser', () => {
  assert.equal(kalenderTag('de')(new Date(2027, 0, 15, 12)), 'Freitag, 15. Januar 2027');
  // Das Komma nach dem Wochentag haengt von der ICU-Version ab (Node, Browser).
  assert.match(kalenderTag('en')(new Date(2027, 0, 15, 12)), /^Friday,? 15 January 2027$/);
  assert.match(SRC, /var attr = ' aria-label="' \+ escapeHtml\(tagLabel\(date\)\) \+ '"';/);
  assert.match(SRC, /attr \+= ' aria-disabled="true" tabindex="-1"'/);
});

test('Datum und Gaeste sind Knoepfe: Fokus, Enter, Leertaste, Escape', () => {
  const ereignisse = {};
  const attr = {};
  let geklickt = 0;
  const el = {
    setAttribute: (k, v) => { attr[k] = v; },
    addEventListener: (typ, fn) => { ereignisse[typ] = fn; },
    click: () => { geklickt++; },
  };
  const ctx = { perTastatur: false };
  vm.createContext(ctx);
  vm.runInContext(schneide('alsKnopf'), ctx);
  ctx.alsKnopf(el);
  assert.deepEqual(attr, { role: 'button', tabindex: '0', 'aria-haspopup': 'dialog', 'aria-expanded': 'false' });
  for (const key of ['Enter', ' ', 'a']) ereignisse.keydown({ key, preventDefault() {} });
  assert.equal(geklickt, 2);
  assert.match(SRC, /alsKnopf\(daterangeWrap\);\nalsKnopf\(guestsWrap\);/);
  assert.match(SRC, /if \(e\.key !== 'Escape' && e\.key !== 'Esc'\) return;/);
});

test('Lighthouse-Punkte: Ueberschrift h2, Kartenname aus dem Inhalt, Kontrast', () => {
  assert.ok(!SRC.includes('<h4 class="offers-category-title">'));
  assert.equal((SRC.match(/<h2 class="offers-category-title">/g) || []).length, 2);
  assert.ok(!SRC.includes('role="button" aria-label="\' + escapeHtml(unitName)'));
  assert.match(INDEX, /\.offer-category\.refundable \{ color: #065f46; \}/);
});

// ---------- Befund 12: Kleinkram ----------
function serverFehler(sprache) {
  const ctx = { window: { t: t(sprache) } };
  vm.createContext(ctx);
  vm.runInContext(variable('SERVER_FEHLER') + ['tFallback', 'serverFehler'].map(schneide).join('\n'), ctx);
  return ctx.serverFehler;
}

test('Fehlertexte des Servers erscheinen uebersetzt, nie roh', () => {
  const de = serverFehler('de');
  const en = serverFehler('en');
  assert.equal(de('This rate is not available for online booking. Please search again or contact mulin@amanthos.com.'), LOCALES.de.booking.error_rate_gone);
  assert.equal(de('Online booking is not possible right now. Please contact the hotel.'), LOCALES.de.booking.error_offline);
  assert.equal(de('Too many requests. Please try again later.'), LOCALES.de.booking.error_too_many);
  assert.equal(de('Arrival date cannot be in the past'), LOCALES.de.booking.error_past_arrival);
  assert.equal(de('Departure must be after arrival'), LOCALES.de.booking.error_departure_order);
  assert.equal(de('Invalid promo code.'), LOCALES.de.booking.promo_invalid);
  assert.equal(de('Booking failed (harness).'), LOCALES.de.booking.error_booking_failed);
  assert.equal(de(undefined), LOCALES.de.booking.error_booking_failed);
  assert.equal(en('This rate is not available for online booking. '), LOCALES.en.booking.error_rate_gone);
  for (const k of ['error_too_many', 'error_offline', 'error_rate_gone', 'error_past_arrival', 'error_departure_order']) {
    assert.ok(LOCALES.de.booking[k] && LOCALES.en.booking[k], k);
  }
  assert.match(SRC, /showStatus\('error', gastFehler\(data\.error\) \|\| serverFehler\(data\.error\)\);/);
});

test('CSP erlaubt die Sourcemaps von Sentry', () => {
  const csp = INDEX.match(/Content-Security-Policy" content="([^"]+)"/)[1];
  const connect = csp.split(';').find((d) => d.trim().startsWith('connect-src'));
  assert.ok(connect.includes('https://browser.sentry-cdn.com'));
});

test('ausgeliefertes Buendel und Cache-Schluessel', () => {
  const min = lies('js/booking.min.js');
  assert.ok(min.includes('amBuchung') && min.includes('popstate') && min.includes('error_rate_gone') && min.includes('aria-haspopup'));
  // Geaendert mit dem Klickpfad-Fix (18.12., tests/booking-direktlink.test.mjs): jeder spaetere
  // Stand hebt den Schluessel wieder; geprueft wird, dass er nicht mehr vor V6 steht.
  assert.match(INDEX, /js\/booking\.min\.js\?v=[a-z0-9]+"/);
  assert.ok(!INDEX.includes('booking.min.js?v=20261216') && !INDEX.includes('booking.min.js?v=20261121'));
});
