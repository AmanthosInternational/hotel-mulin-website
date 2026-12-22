// Klickpfad-Test vom 18.12.2026 (iPhone-Ansicht, Meta-Landeseiten), Befunde K1 und K4:
// K1 Der Direktlink mit Datum und rate= landete beim Laden auf den Zusatzleistungen
//    (scrollY rund 2540 px), Zimmer und Preis lagen rund 1500 px darueber.
// K4 Beim Zusatz Hund stand in den ersten Sekunden "CHF 25.00 / booking.per_day".
// Ohne Browser wie booking-v6.test.mjs: Funktionen aus js/booking.js geschnitten.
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

// window.t wie js/i18n.js: unbekannter oder noch nicht geladener Schluessel kommt zurueck.
function t(sprache) {
  return (key) => {
    if (!sprache) return key;
    const [bereich, k] = key.split('.');
    const v = LOCALES[sprache][bereich] && LOCALES[sprache][bereich][k];
    return v === undefined ? key : v;
  };
}

// ---------- K1: Scrollziel nach der Vorauswahl ----------
const OFFERS = [
  { unitGroupCode: 'DZ', ratePlanCode: 'NONREFBB_IBE' },
  { unitGroupCode: 'DBRB', ratePlanCode: 'NONREFBB_IBE' },
  { unitGroupCode: 'DBRB', ratePlanCode: 'STANDARDBB_IBE' },
];

function auswahlUmgebung(preselect) {
  const gezeigt = [];
  const guestForm = { name: 'guestForm', style: {} };
  const karten = OFFERS.map((o, i) => ({ name: 'karte' + i, classList: { add() {} } }));
  const offersGrid = {
    name: 'offersGrid',
    querySelector(sel) {
      const m = /^\.offer-card\[data-index="(\d+)"\]$/.exec(sel);
      return m ? karten[Number(m[1])] || null : null;
    },
  };
  const ctx = {
    PROPERTY_ID: 'MUBRIG', currentOffers: OFFERS, selectedOffer: null, appliedPromo: null, selectedUpsells: {},
    deepLink: { search: { arrival: '2027-01-10' }, preselect, google: null },
    deepLinkPreselected: false, deepLinkOfferIndex: -1, deepLinkPriceChecked: false,
    guestForm, offersGrid, bookingStatus: { style: {} },
    document: { getElementById: () => null },
    gtmPush() {}, kartenMarkieren() {}, gastAuswahl() {}, updatePriceDisplay() {}, renderUpsells() {},
    getUpsellTotal: () => 0, schrittMerken() {}, checkGooglePrice() {},
    schrittZeigen: (el) => gezeigt.push(el ? el.name : null),
  };
  vm.createContext(ctx);
  vm.runInContext(['stripProperty', 'codeMatches', 'findPreselectIndex', 'selectOffer', 'applyDeepLinkToOffers']
    .map(schneide).join('\n'), ctx);
  return { ctx, gezeigt };
}

test('K1: Direktlink mit Vorauswahl zeigt die gewaehlte Karte, nicht die Zusatzleistungen', () => {
  const { ctx, gezeigt } = auswahlUmgebung({ room: 'DBRB', rate: 'NONREFBB_IBE' });
  ctx.applyDeepLinkToOffers();
  assert.equal(ctx.selectedOffer, OFFERS[1], 'Vorauswahl unveraendert');
  assert.deepEqual(gezeigt, ['karte1'], 'Scrollziel ist die Karte mit Zimmer und Preis');
  // Ein Sprachwechsel rendert die Liste neu: kein zweiter Sprung.
  ctx.applyDeepLinkToOffers();
  assert.deepEqual(gezeigt, ['karte1']);
});

test('K1: Vorauswahl nur ueber rate (wie in den Anzeigen) zeigt die erste passende Karte', () => {
  const { ctx, gezeigt } = auswahlUmgebung({ room: null, rate: 'NONREFBB_IBE' });
  ctx.applyDeepLinkToOffers();
  assert.deepEqual(gezeigt, ['karte0']);
});

test('K1: ohne passendes Angebot kein Sprung, kein Formular', () => {
  const { ctx, gezeigt } = auswahlUmgebung({ room: 'SUITE', rate: null });
  ctx.applyDeepLinkToOffers();
  assert.deepEqual(gezeigt, []);
  assert.equal(ctx.selectedOffer, null);
});

test('K1: ein Tipp auf eine Karte fuehrt wie bisher an den Anfang des Formulars', () => {
  const { ctx, gezeigt } = auswahlUmgebung(null);
  ctx.selectOffer(2);
  assert.deepEqual(gezeigt, ['guestForm']);
});

test('K1: fehlt die Karte im Raster, faellt der Sprung auf das Formular zurueck', () => {
  const { ctx, gezeigt } = auswahlUmgebung({ room: 'DBRB', rate: 'NONREFBB_IBE' });
  ctx.offersGrid.querySelector = () => null;
  ctx.applyDeepLinkToOffers();
  assert.deepEqual(gezeigt, ['guestForm']);
});

// ---------- K4: Preis je Tag bei den Zusatzleistungen ----------
function upsellUmgebung(sprache, lang, gewaehlt = {}) {
  const grid = { innerHTML: '', querySelectorAll: () => [] };
  const ctx = {
    window: { t: t(sprache), getLang: () => lang },
    document: { getElementById: (id) => (id === 'upsellGrid' ? grid : null) },
    selectedUpsells: gewaehlt, updatePriceDisplay() {}, escapeHtml: (s) => String(s),
  };
  vm.createContext(ctx);
  vm.runInContext(variable('UPSELL_ITEMS') + ['textOder', 'renderUpsells'].map(schneide).join('\n'), ctx);
  ctx.renderUpsells();
  return { ctx, grid };
}

test('K4: solange die Sprachdatei laedt, nie der Schluessel, sondern Tag oder day', () => {
  const de = upsellUmgebung(null, 'de').grid.innerHTML;
  assert.ok(!de.includes('booking.per_day'), 'kein Schluessel');
  assert.ok(de.includes('CHF 25.00 / Tag'), 'Hund je Tag');
  assert.equal((de.match(/ \/ Tag</g) || []).length, 3, 'Hund, Handtuecher, Decke');
  const en = upsellUmgebung(null, 'en').grid.innerHTML;
  assert.ok(!en.includes('booking.per_day'));
  assert.ok(en.includes('CHF 25.00 / day'));
});

test('K4: mit geladener Sprachdatei der Text aus der Sprachdatei', () => {
  assert.ok(upsellUmgebung('de', 'de').grid.innerHTML.includes('CHF 25.00 / ' + LOCALES.de.booking.per_day));
  assert.ok(upsellUmgebung('en', 'en').grid.innerHTML.includes('CHF 25.00 / ' + LOCALES.en.booking.per_day));
});

test('K4: Neuzeichnen behaelt die gewaehlten Zusatzleistungen', () => {
  const { ctx, grid } = upsellUmgebung('de', 'de');
  ctx.selectedUpsells.dog = { id: 'dog' };
  ctx.renderUpsells();
  assert.match(grid.innerHTML, /class="upsell-card selected" data-upsell-id="dog"[^>]*aria-checked="true"/);
  assert.match(grid.innerHTML, /class="upsell-card" data-upsell-id="beer"[^>]*aria-checked="false"/);
});

test('K4: nach dem Laden der Sprachdatei werden die Zusatzleistungen neu gezeichnet', () => {
  const start = SRC.indexOf("document.addEventListener('languageChanged', function () {\n  try {\n    if (typeof updateGuestsLabel");
  assert.ok(start > 0, 'Sprach-Hoerer der Buchungsmaske');
  const block = SRC.slice(start, SRC.indexOf('\n});', start));
  assert.match(block, /if \(selectedOffer\) \{ gastZeichnen\(\); renderUpsells\(\); \}/);
});

// ---------- ausgeliefert ----------
test('ausgeliefertes Buendel und Cache-Schluessel', () => {
  const min = lies('js/booking.min.js');
  assert.ok(min.includes('"day"'), 'K4: Ersatztext im Buendel');
  assert.ok(min.includes('" selected":""'), 'K4: Markierung beim Neuzeichnen im Buendel');
  // Geaendert mit dem Sprachhinweis (22.12.2026): jeder spaetere Stand hebt den Schluessel
  // wieder; geprueft wird, dass er nicht mehr auf dem Stand davor steht.
  assert.match(INDEX, /js\/booking\.min\.js\?v=[a-z0-9]+"/);
  assert.ok(!INDEX.includes('booking.min.js?v=20261217'));
});
