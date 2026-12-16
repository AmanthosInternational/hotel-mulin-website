// V5 aus docs/research/mulin-buchungsstrecke-2026-12-16.md (amanthos-platform): Datum im
// Ergebniskopf, Zimmerzahl, Treuepreis-Text, Ueberlappung der Extras, stehende Fehlermeldung.
// Ohne Browser wie booking-kurtaxe.test.mjs: Funktionen aus js/booking.js geschnitten.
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

function kopf(sprache) {
  const ctx = { window: { getLang: () => sprache } };
  vm.createContext(ctx);
  vm.runInContext(['getLocaleTag', 'getMonthShort', 'getDayName', 'fmtDate', 'summaryDates'].map(schneide).join('\n'), ctx);
  return ctx.summaryDates;
}

test('Ergebniskopf: Datum wie im Suchfeld statt roh im ISO-Format', () => {
  assert.equal(kopf('de')('2027-01-15', '2027-01-17'), 'Fr, 15. Jan  →  So, 17. Jan');
  assert.equal(kopf('en')('2027-01-15', '2027-01-17'), 'Fri, Jan 15  →  Sun, Jan 17');
  assert.ok(!/\d{4}-\d{2}-\d{2}/.test(kopf('de')('2027-01-15', '2027-01-17')));
  // Ohne lesbares Datum bleibt der Rohwert, es entsteht kein "Invalid Date".
  assert.equal(kopf('de')('x', '2027-01-17'), 'x  →  2027-01-17');
  assert.match(SRC, /offers-summary-dates">' \+ escapeHtml\(summaryDates\(data\.arrival, data\.departure\)\)/);
  assert.ok(!SRC.includes("escapeHtml(data.arrival) + ' &mdash; '"));
});

test('Zimmerzahl: 16 ueberall, auch in den Uebersetzungen der haeufigen Fragen', () => {
  for (const lang of ['de', 'en']) {
    const l = LOCALES[lang];
    assert.match(l.faq.a_rooms, /\b16\b/, lang);
    assert.match(l.rooms.overview, /\b16\b/, lang);
  }
  for (const text of [INDEX, lies('llms.txt'), JSON.stringify(LOCALES)]) {
    assert.ok(!/\b15 (Zimmer|rooms)\b/.test(text));
  }
});

test('kein Treuepreis fuer jeden Gast: Direktpreis und Direktbuchungsrabatt, Zahl unveraendert', () => {
  const b = { de: LOCALES.de.booking, en: LOCALES.en.booking };
  assert.equal(b.de.rateplan_nonrefbb_ibe, 'Direktpreis, nicht erstattbar');
  assert.equal(b.de.rateplan_loyalty_badge, '11% Direktbuchungsrabatt');
  assert.equal(b.en.rateplan_nonrefbb_ibe, 'Direct Rate, Non-Refundable');
  assert.equal(b.en.rateplan_loyalty_badge, '11% Direct Booking Discount');
  // Nur angezeigte Texte zaehlen, die Schluesselnamen (rateplan_loyalty_badge) bleiben.
  const werte = (o) => (typeof o === 'string' ? [o] : Object.values(o).flatMap(werte));
  assert.ok(!werte(LOCALES).some((w) => /treue|loyalty/i.test(w)));
  assert.ok(!/Loyalty/.test(SRC));
  // Der Gaestepreis mit Code bleibt, wie er war.
  assert.equal(b.de.rateplan_gast, 'Gästepreis, nicht erstattbar');
});

test('Extras: Preis und Auswahl stehen unter dem Text, Spalte nie breiter als der Platz', () => {
  // Geaendert mit V6 (Stresstest 17.12.): die Regel galt erst ab 600 px; am Handy ragten
  // die Karten ueber das Formular. Sie gilt jetzt auf allen Breiten.
  const start = INDEX.indexOf('/* Extras (V5, V6)');
  assert.ok(start > 0 && INDEX.lastIndexOf('<style', start) > INDEX.lastIndexOf('</style>', start));
  const regel = INDEX.slice(start, INDEX.indexOf('</style>', start));
  assert.match(regel, /\.upsell-grid \{ grid-template-columns: repeat\(auto-fill, minmax\(min\(220px, 100%\), 1fr\)\); \}/);
  assert.match(regel, /\.upsell-card \{ flex-wrap: wrap;/);
  assert.match(regel, /\.upsell-card-info \{ flex: 1 1 calc\(100% - 3\.5rem\); \}/);
  assert.ok(!INDEX.includes('@media (min-width: 600px) {\n      .upsell-card'));
});

test('Fehlermeldung eines frueheren Klicks verschwindet, sobald die Angaben stimmen', () => {
  const klick = SRC.slice(SRC.indexOf("confirmBtn.addEventListener('click'"));
  const email = klick.indexOf('if (!isValidEmail(email))');
  const weg = klick.indexOf("if (bookingStatus) bookingStatus.style.display = 'none';");
  const los = klick.indexOf("gtmPush('submit_booking'");
  assert.ok(email > 0 && weg > email && weg < los, [email, weg, los].join());
});

test('ausgeliefertes Buendel und Cache-Schluessel', () => {
  const min = lies('js/booking.min.js');
  assert.ok(min.includes('offers-summary-dates') && !min.includes('Loyalty') && min.includes('Direct Booking Discount'));
  // Geaendert mit V6 (Stresstest 17.12.): jeder spaetere Stand hebt den Schluessel wieder;
  // geprueft wird, dass er nicht mehr auf dem Stand vor V5 steht.
  assert.match(INDEX, /js\/booking\.min\.js\?v=[a-z0-9]+"/);
  assert.ok(!INDEX.includes('booking.min.js?v=20261216zahlknopf'));
});
