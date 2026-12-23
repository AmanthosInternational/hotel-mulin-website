// V1 (Freigabe K-3356 a, 16.12.2026): Der letzte Knopf heisst "Weiter zur Zahlung" mit Betrag,
// darueber steht, dass jetzt der volle Betrag per Karte bezahlt wird, die Frist von 90 Minuten
// und bei erstattbarer Rate die kostenlose Stornofrist aus dem Angebot.
// Ohne Browser: die Funktionen werden aus js/booking.js geschnitten und in einem vm-Kontext
// mit gestellten Angeboten ausgefuehrt, wie in booking-kurtaxe.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');
const SRC = lies('js/booking.js');
const LOCALES = { de: JSON.parse(lies('locales/de.json')), en: JSON.parse(lies('locales/en.json')) };
// zahlungDrin seit dem Bauplan mulin-zahlung-eingebettet: payHintText fragt, ob in der Seite bezahlt wird.
const FUNKTIONEN = ['tFallback', 'formatPolicyDate', 'confirmBtnHtml', 'zahlungDrin', 'payHintText', 'updatePayHint'];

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

const ICON_ZEILE = SRC.split('\n').find((z) => z.startsWith('var CONFIRM_ICON = '));

const REFUNDABLE = { category: 'Refundable', cancellationFee: { dueDateTime: '2027-01-20T15:00:00+01:00' } };
const NONREF = { category: 'Non-Refundable', cancellationFee: { dueDateTime: '2027-01-01T00:00:00+01:00' } };

function seite({ angebot = REFUNDABLE, cents = 47280, sprache = 'de', frist = 90, disabled = false } = {}) {
  const hint = { textContent: 'alt', hidden: true };
  const btn = { innerHTML: 'alt', disabled };
  const ctx = {
    selectedOffer: angebot,
    confirmBtn: btn,
    getPriceBreakdown: () => (cents === null ? null : { currency: 'CHF', totalCents: cents }),
    escapeHtml: (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;'),
    document: { getElementById: (id) => (id === 'payHint' ? hint : null) },
    window: {
      t: (key) => key.split('.').reduce((o, k) => (o ? o[k] : undefined), LOCALES[sprache]) || key,
      amZahlung: frist === null ? undefined : { FRIST_MIN: frist },
    },
  };
  vm.createContext(ctx);
  vm.runInContext(ICON_ZEILE + '\n' + FUNKTIONEN.map(schneide).join('\n'), ctx);
  ctx.updatePayHint();
  return { hint, btn, ctx };
}

// Ohne ?lang oder Umschreiben der Adresse: die Zahlungsseite folgt der Browsersprache.
const SPRACHE = {
  de: 'Die Zahlungsseite erscheint in der Sprache Ihres Browsers, Sie können sie dort umstellen.',
  en: 'The payment page opens in your browser\'s language, you can change it there.',
};
const knopftext = (html) => html.replace(/<svg[\s\S]*<\/svg>\s*/, '');

test('Knopf: "Weiter zur Zahlung" mit Gesamtbetrag, Deutsch und Englisch', () => {
  assert.equal(knopftext(seite().btn.innerHTML), 'Weiter zur Zahlung · CHF 472.80');
  assert.equal(knopftext(seite({ sprache: 'en' }).btn.innerHTML), 'Continue to payment · CHF 472.80');
  assert.match(seite().btn.innerHTML, /^<svg /);
});

test('Hinweis bei erstattbarer Rate: volle Zahlung per Karte, 90 Minuten, Stornofrist aus dem Angebot', () => {
  const { hint } = seite();
  assert.equal(hint.hidden, false);
  assert.equal(hint.textContent, 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ohne Zahlung verfällt die Reservierung nach 90 Minuten. Kostenlose Stornierung bis 20.01.2027. ' + SPRACHE.de);
  assert.equal(seite({ sprache: 'en' }).hint.textContent, 'You pay the full amount by card or Twint now. Without payment the reservation expires after 90 minutes. Free cancellation until 20.01.2027. ' + SPRACHE.en);
});

test('Hinweis bei nicht erstattbarer Rate oder ohne Frist im Angebot: keine Stornofrist', () => {
  assert.ok(!/Stornierung/.test(seite({ angebot: NONREF }).hint.textContent));
  assert.ok(!/Stornierung/.test(seite({ angebot: { category: 'Refundable' } }).hint.textContent));
  assert.match(seite({ angebot: NONREF }).hint.textContent, /90 Minuten\. Die Zahlungsseite [^.]+\.$/);
});

test('die Frist kommt aus js/zahlung.js, fehlt das Modul, gelten 90 Minuten', () => {
  assert.match(seite({ frist: 75 }).hint.textContent, /nach 75 Minuten/);
  assert.match(seite({ frist: null }).hint.textContent, /nach 90 Minuten/);
});

test('ohne Betrag (kein Angebot oder Gratisbuchung): alter Knopftext, kein Hinweis', () => {
  for (const cents of [null, 0]) {
    const { hint, btn } = seite({ cents });
    assert.equal(hint.hidden, true, String(cents));
    assert.equal(hint.textContent, '');
    assert.equal(knopftext(btn.innerHTML), 'Reservierung bestätigen');
  }
});

// Auftrag 22.12.2026, Punkt 6c: die flexible Rate steht zuerst, solange sie kostenlos
// stornierbar ist. renderOffers aus js/booking.js mit gestellten Karten.
function reihenfolge(angebote) {
  const grid = { innerHTML: '', querySelectorAll: () => [] };
  const ctx = { currentOffers: angebote, searchParams: {}, offersGrid: grid, window: {},
    escapeHtml: String, summaryDates: () => '', hotelMicrodataOpen: () => '<div>', applyDeepLinkToOffers() {},
    renderOfferCard: (o, klasse, index) => '[' + klasse + ' ' + index + ']' };
  vm.createContext(ctx);
  vm.runInContext(['nochStornierbar', 'renderOffers'].map(schneide).join('\n'), ctx);
  ctx.renderOffers({ nights: 2, adults: 2 });
  return grid.innerHTML.match(/\[[a-z-]+ \d+\]/g);
}
const frist = (ms) => ({ category: 'Refundable', cancellationFee: { dueDateTime: new Date(Date.now() + ms).toISOString() } });

test('test_flexibel_zuerst_nur_mit_frist_in_der_zukunft', () => {
  const N = ['[non-refundable 0]', '[refundable 1]'];
  assert.deepEqual(reihenfolge([NONREF, frist(864e5)]), [N[1], N[0]], 'stornierbar: flexibel zuerst');
  assert.deepEqual(reihenfolge([NONREF, frist(-1000)]), N, 'Frist vorbei: guenstigster Preis zuerst');
  assert.deepEqual(reihenfolge([NONREF, { category: 'Refundable' }]), N, 'ohne Frist: wie bisher');
  assert.deepEqual(reihenfolge([NONREF]), [N[0]]);
  assert.deepEqual(reihenfolge([frist(864e5)]), ['[refundable 0]']);
  assert.deepEqual(reihenfolge([NONREF, frist(-1000), frist(864e5)]),
    ['[refundable 1]', '[refundable 2]', '[non-refundable 0]'], 'alle Karten genau einmal');
});

// Punkt 6b: /sofortbuchung/ gab 404.
test('test_schraegstrich_fuehrt_auf_die_sofortseite', () => {
  const html = lies('sofortbuchung/index.html');
  const skript = /<script>([\s\S]*?)<\/script>/.exec(html)[1];
  const ziele = [];
  vm.runInNewContext(skript, { window: { location: { search: '?utm_source=meta&notrack=1', hash: '#x', replace: (z) => ziele.push(z) } } });
  // Mit Endung: das Ziel ist eine Datei und kann nie zurueck auf den Ordner fuehren.
  assert.deepEqual(ziele, ['/sofortbuchung.html?utm_source=meta&notrack=1#x']);
  assert.match(html, /<noscript><meta http-equiv="refresh" content="0; url=\/sofortbuchung\.html"><\/noscript>/);
  assert.match(html, /<meta name="robots" content="noindex">/);
  assert.ok(lies('sofortbuchung.html').length > 0);
});

test('waehrend die Buchung laeuft, bleibt der Fortschrittstext auf dem Knopf', () => {
  assert.equal(seite({ disabled: true }).btn.innerHTML, 'alt');
});

test('Zahlarten im Text: Karte und Twint (seit 23.12.2026 auf der Zahlungsseite), sonst keine', () => {
  for (const lang of ['de', 'en']) {
    const b = LOCALES[lang].booking;
    for (const key of ['pay_continue', 'pay_hint', 'pay_hint_free_until', 'pay_hint_language']) assert.ok(b[key], lang + ' ' + key);
    assert.match(b.pay_hint, lang === 'de' ? /per Karte oder Twint/ : /by card or Twint/);
    assert.ok(!/paypal|apple|google pay|rechnung|invoice/i.test(b.pay_hint), lang);
    assert.ok(b.pay_hint.includes('{frist}') && b.pay_hint_free_until.includes('{datum}'), lang);
  }
});

test('Verdrahtung: Zeile vor dem Knopf, Knopf auf pay_continue, alle Ruecksetzungen ueber confirmBtnHtml', () => {
  const index = lies('index.html');
  const zeile = index.indexOf('id="payHint"');
  const knopf = index.indexOf('id="confirmBookingBtn"');
  assert.ok(zeile > 0 && zeile < knopf);
  assert.match(index.slice(knopf, knopf + 400), /data-i18n="booking\.pay_continue"/);
  assert.equal((SRC.match(/confirmBtn\.innerHTML = confirmBtnHtml\(\);/g) || []).length, 3);
  assert.ok(!/confirmBtn\.innerHTML = '<svg/.test(SRC));
  assert.match(SRC, /box\.style\.display = 'block';\n  updatePayHint\(\);/);
  // Das ausgelieferte Buendel traegt dieselbe Logik.
  const min = lies('js/booking.min.js');
  assert.ok(min.includes('per Karte oder Twint'));
  assert.ok(min.includes('booking.pay_hint_free_until') && min.includes('booking.pay_continue'));
});
