// Verdrahtung, echter Code auf echten Code: js/booking.js, js/zahlung.js und js/deeplink.js
// laufen zusammen. Ein Deep Link sucht und waehlt ein Angebot, der Test fuellt das Formular
// mit erfundenen Angaben und klickt auf Reservieren. fetch ist vorgetaeuscht.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quelle, seite, ruhe, LINK, MINUTE } from './zahlung-stub.mjs';

// >>> je Website
const HAUS = 'MUBRIG';
const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-mubrig.json'));
const ZUSATZ = '';
// <<< je Website

const ERSTES = ANGEBOTE.offers[0];
const SUCHE = `?arrival=2027-02-14&departure=2027-02-17&adults=2&room=${ERSTES.unitGroupId}&rate=${ERSTES.ratePlanCode}${ZUSATZ}`;
const BUCHUNG = { success: true, confirmationId: 'TEST-0001', reservationId: 'TEST-0001-1', propertyId: HAUS, paymentRequired: true };
const ENTFALLEN = ['showPaymentStep', 'pollPaymentStatus', 'showPaymentUncertain', 'cancelUnpaidBooking', 'window.open'];

function webseite(opts) {
  const s = seite(opts);
  s.meta = [];
  s.gtag = [];
  s.fenster.gtag = (...a) => s.gtag.push(a);
  s.fenster.plausible = () => {};
  s.fenster.amMeta = { event: (n, d) => s.meta.push([n, { ...d }]), tracking: () => null };
  return s.laden('js/deeplink.js', 'js/zahlung.js', 'js/booking.js');
}

async function buchen(buchung, weitere = () => ({ status: 200, daten: {} }), vorher = () => {}) {
  const s = webseite({
    suche: SUCHE,
    antwort: (pfad, body, nr) => {
      if (pfad === '/api/offers') return { status: 200, daten: ANGEBOTE };
      if (pfad === '/api/bookings') return { status: 201, daten: buchung };
      return weitere(pfad, body, nr);
    },
  });
  await ruhe();
  for (const [id, wert] of [['guest-first', 'Test'], ['guest-last', 'Gast'], ['guest-email', 'gast@example.com'], ['guest-phone', '']]) {
    s.doc.getElementById(id).value = wert;
  }
  vorher(s);
  s.doc.getElementById('confirmBookingBtn').click();
  await ruhe();
  assert.equal(s.spur.posts[0] && s.spur.posts[0].body.ratePlanId, ERSTES.ratePlanId);
  assert.deepEqual(s.spur.gefangen, []);
  return s;
}

const bezahlschritt = (s) => s.doc.getElementById('paymentStep').innerHTML;
const namen = (s) => s.meta.map((e) => e[0]);

test('Buchung mit Link geht ohne weiteren Klick zur Zahlung', async () => {
  const s = await buchen({ ...BUCHUNG, paymentLink: LINK });
  assert.deepEqual([s.spur.ziele, s.ansicht, bezahlschritt(s)], [[LINK], 'weiterleitung', '']);
  const { v, zeit, ...rest } = s.gemerkt;
  assert.deepEqual(rest, { res: 'TEST-0001-1', buchung: 'TEST-0001', haus: HAUS, link: LINK,
    betrag: s.spur.posts[0].body.totalAmount, waehrung: 'CHF', sprache: 'de', gemeldet: false });
  assert.ok(!s.lager.m.get('amZahlung.v1').includes('gast@'));
  assert.ok(namen(s).includes('payment_initiated') && !namen(s).includes('payment_completed'));
});

test('Rueckkehr bezahlt: payment_completed genau einmal ueber das echte gtmPush, mit Betrag', async () => {
  const erste = await buchen({ ...BUCHUNG, paymentLink: LINK });
  const betrag = erste.spur.posts[0].body.totalAmount;
  erste.uhr.t += 3 * MINUTE;
  const bezahlt = () => ({ status: 200, daten: { paid: true } });
  const s = webseite({ lager: erste.lager, uhr: erste.uhr, suche: '?payment=return', antwort: bezahlt });
  await ruhe();
  const neu = webseite({ lager: erste.lager, uhr: erste.uhr, suche: '?payment=return', antwort: bezahlt });
  await ruhe();
  assert.deepEqual([s.ansicht, neu.ansicht], ['bezahlt', 'bezahlt']);
  const kaeufe = [...s.meta, ...neu.meta].filter((e) => e[0] === 'payment_completed');
  assert.deepEqual(kaeufe, [['payment_completed', { booking_id: 'TEST-0001', total_price: betrag, currency: 'CHF' }]]);
  const ga4 = [...s.gtag, ...neu.gtag].filter((a) => a[0] === 'event');
  assert.equal(ga4.filter((a) => a[1] === 'payment_completed').length, 1);
  const ads = ga4.filter((a) => a[1] === 'conversion');
  assert.deepEqual(ads.map((a) => [a[2].value, a[2].currency, a[2].transaction_id]), [[betrag, 'CHF', 'TEST-0001']]);
});

test('fremder Link oder keiner: Knopf fuer einen neuen Link, keine Navigation, danach direkt weiter', async () => {
  for (const paymentLink of [undefined, 'https://eu.adyen.link.example.com/x']) {
    const s = await buchen({ ...BUCHUNG, paymentLink }, () => ({ status: 200, daten: { paymentLink: LINK } }));
    assert.deepEqual([s.spur.ziele, s.dialog, s.gemerkt], [[], null, null]);
    assert.ok(bezahlschritt(s).includes('retryPaymentBtn'));
    s.doc.getElementById('retryPaymentBtn').click();
    await ruhe();
    assert.ok(s.spur.posts[1].url.endsWith('/api/payment-link'));
    assert.deepEqual([s.spur.ziele, s.ansicht], [[LINK], 'weiterleitung']);
  }
});

test('fehlt das Modul, fuehrt der Link trotzdem zur Zahlung, auch der neu angeforderte', async () => {
  const ohne = (s) => { delete s.fenster.amZahlung; };
  const s = await buchen({ ...BUCHUNG, paymentLink: LINK }, undefined, ohne);
  assert.deepEqual([s.spur.ziele, s.dialog], [[LINK], null]);
  const t = await buchen(BUCHUNG, () => ({ status: 200, daten: { paymentLink: LINK } }), ohne);
  t.doc.getElementById('retryPaymentBtn').click();
  await ruhe();
  assert.deepEqual(t.spur.ziele, [LINK]);
});

test('Link erst beim zweiten Versuch: die Frist zaehlt ab der Buchung', async () => {
  const s = await buchen(BUCHUNG, () => ({ status: 200, daten: { paymentLink: LINK } }));
  const gebucht = s.uhr.t;
  s.uhr.t += 40 * MINUTE;
  s.doc.getElementById('retryPaymentBtn').click();
  await ruhe();
  assert.equal(s.gemerkt.zeit, gebucht);
});

test('Link aus der Stornomail: "Neu suchen" laesst die vorausgewaehlte Suche stehen', async () => {
  const erste = await buchen({ ...BUCHUNG, paymentLink: LINK });
  erste.uhr.t += 100 * MINUTE;
  const s = webseite({ lager: erste.lager, uhr: erste.uhr, suche: SUCHE,
    antwort: (pfad) => ({ status: 200, daten: pfad === '/api/offers' ? ANGEBOTE : { paid: false, reason: 'cancelled' } }) });
  await ruhe();
  const maske = () => [s.doc.getElementById('offersGrid').innerHTML + s.doc.getElementById('offersGrid').textContent, s.doc.getElementById('booking').style.display];
  const vorher = maske();
  assert.equal(s.ansicht, 'storniert');
  assert.ok(vorher[0].length > 100);
  s.knopf('Neu suchen').click();
  assert.deepEqual([s.dialog, maske()], [null, vorher]);
});

test('Gratisbuchung bleibt, wie sie war', async () => {
  const s = await buchen({ ...BUCHUNG, paymentRequired: false });
  assert.deepEqual([s.spur.ziele, s.dialog, s.gemerkt], [[], null, null]);
  assert.ok(bezahlschritt(s).includes('TEST-0001'));
});

test('der alte Bezahlschritt ist ganz weg', () => {
  for (const name of ENTFALLEN) assert.ok(!quelle('js/booking.js').includes(name), name);
});

test('das Modul steht auf jeder Seite vor der Buchungsmaske', () => {
  const html = quelle('index.html');
  const a = html.indexOf('js/zahlung.js');
  assert.ok(a > 0 && a < html.search(/js\/booking(\.min)?\.js[^>]*defer/));
});
