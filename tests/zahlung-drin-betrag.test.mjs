// Die gezeigte Summe gegen die Summe des Servers (Bauplan mulin-zahlung-eingebettet, K4): stimmen
// sie nicht auf den Rappen, lehnt der Server mit 409 betrag ab und der Gast muss neu suchen.
// Die Sollwerte hat die Rechnung des Servers erzeugt (Zimmer, Kurtaxe, Kinder, Extras, Rabatt),
// hier rechnen die echten Funktionen aus js/booking.js und js/sofort-kern.js. Werte erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { quelle } from './zahlung-stub.mjs';

const SRC = quelle('js/booking.js');
const kern = createRequire(import.meta.url)('../js/sofort-kern.js');

// Fall, Zimmer, Kurtaxe der Erwachsenen, Abreise (Anreise 2027-02-14), Erwachsene, Kinder, Extras, Gutschein, Soll in Rappen
const FAELLE = [
  ["ohne Extra", 472.8, 19.2, "2027-02-17", 2, 0, [], null, 49200],
  ["Extras einmalig", 472.8, 19.2, "2027-02-17", 2, 0, ["wine_red", "beer"], null, 54880],
  ["Extras je Nacht", 472.8, 19.2, "2027-02-17", 2, 0, ["dog", "towels", "blankets"], null, 61200],
  ["eine Nacht, alle Extras", 289.05, 3.2, "2027-02-15", 1, 0, ["wine_red", "wine_white", "beer", "roses_champagne", "dog", "towels", "blankets"], null, 53885],
  ["mit einem Kind", 472.8, 19.2, "2027-02-17", 2, 1, [], null, 50160],
  ["drei Erwachsene, zwei Kinder, Hund", 1033.35, 67.2, "2027-02-21", 3, 2, ["dog"], null, 132035],
  ["Gutschein 10 Prozent, nie auf die Kurtaxe", 472.8, 19.2, "2027-02-17", 2, 1, ["beer"], {"discount": 0.1}, 46053],
  ["Gutschein 15 Prozent auf halbem Rappen", 133.1, 3.2, "2027-02-15", 1, 0, [], {"discount": 0.15}, 11633],
  ["Gutschein 12.5 Prozent auf halbem Rappen", 100.6, 6.4, "2027-02-15", 2, 0, [], {"discount": 0.125}, 9442],
  ["Festpreis", 472.8, 19.2, "2027-02-17", 2, 2, ["roses_champagne"], {"discount": 0, "fixedPrice": 399.95}, 43835],
  ["Festpreis ueber dem Preis", 210.0, 6.4, "2027-02-15", 2, 0, [], {"discount": 0, "fixedPrice": 500.0}, 21640]
];

function funktion(name) {
  const a = SRC.indexOf('\nfunction ' + name + '(');
  assert.ok(a >= 0, name);
  const zeile = SRC.slice(a, SRC.indexOf('\n', a + 1));
  return zeile.trimEnd().endsWith('}') ? zeile : SRC.slice(a, SRC.indexOf('\n}', a) + 2);
}

function kontext() {
  const c = vm.createContext({ selectedOffer: null, searchParams: {}, selectedUpsells: {}, appliedPromo: null });
  const von = SRC.indexOf('var UPSELL_ITEMS = [');
  vm.runInContext(['getPriceBreakdown', 'getUpsellTotal', 'getCityTaxTotal', 'getOfferCityTax', 'getBookingNights', 'roundCHF'].map(funktion).join('\n') +
    '\n' + SRC.slice(von, SRC.indexOf('\n];', von) + 3), c);
  return c;
}

const angebot = (zimmer, kurtaxe) => ({ totalGrossAmount: { amount: zimmer, currency: 'CHF' }, cityTax: { amount: kurtaxe, currency: 'CHF', included: false } });

test('Startseite: gezeigte Summe gleich Summe des Servers, in ganzen Rappen', () => {
  const c = kontext();
  for (const [fall, zimmer, kurtaxe, abreise, erwachsene, kinder, extras, gutschein, soll] of FAELLE) {
    Object.assign(c, { selectedOffer: angebot(zimmer, kurtaxe), appliedPromo: gutschein,
      searchParams: { arrival: '2027-02-14', departure: abreise, adults: String(erwachsene), children: String(kinder) },
      selectedUpsells: Object.fromEntries(extras.map((id) => [id, c.UPSELL_ITEMS.find((u) => u.id === id)])) });
    assert.equal(c.getPriceBreakdown().totalCents, soll, fall);
  }
});

test('Sofortseite: gezeigte Summe gleich Summe des Servers', () => {
  const ohne = FAELLE.filter((f) => !f[6].length && !f[7]);
  assert.ok(ohne.length >= 2);
  for (const [fall, zimmer, kurtaxe, , erwachsene, kinder, , , soll] of ohne) {
    assert.equal(Math.round(kern.gesamt(angebot(zimmer, kurtaxe), erwachsene, kinder).gesamt * 100), soll, fall);
  }
});

// Bei jedem Ansatz in ganzen Rappen je Person und Nacht geht der Kinderanteil ohne Rest auf.
test('Kurtaxe: Erwachsene plus Kinder ohne Rundungsrest, 3.20 und andere Ansaetze', () => {
  const c = kontext();
  for (const ansatz of [250, 300, 320, 455]) {
    for (let e = 1; e <= 6; e += 1) for (let k = 0; e + k <= 6; k += 1) for (let n = 1; n <= 30; n += 1) {
      c.searchParams = { adults: String(e), children: String(k) };
      const o = angebot(100, (ansatz * e * n) / 100);
      const soll = ansatz * (e + k) * n;
      assert.deepEqual([Math.round(c.getOfferCityTax(o) * 100), Math.round(kern.gesamt(o, e, k).kurtaxe * 100)], [soll, soll], [ansatz, e, k, n].join());
    }
  }
});
