// Sofortseite und js/zahlung.js, echter Code auf echten Code: sofort-kern.js, sofort-buchen.js
// und das Modul. Gemerkt wird vor der Weiterleitung, und die Zahlung geht immer vor.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quelle, seite, ruhe, LINK, MINUTE } from './zahlung-stub.mjs';

const ANGEBOT = JSON.parse(quelle('tests/fixtures/sofort-angebote.json'))[0];
const OFFER = JSON.parse(quelle('tests/fixtures/offers-mubrig-kurtaxe.json')).offers.find((o) => o.ratePlanCode === 'NONREFBB_IBE');
const AUSWAHL = { angebot: ANGEBOT, offer: OFFER, anreise: '2027-02-14', abreise: '2027-02-17', erwachsene: 2, kinder: 0 };
const ANTWORT = { success: true, confirmationId: 'TEST-0001', reservationId: 'TEST-0001-1', propertyId: 'MUBRIG', paymentRequired: true, paymentLink: LINK };
const GAST = { vorname: 'Testvorname', nachname: 'Testnachname', email: 'gast@example.com' };

async function buchen({ modul = true, ersatz, ...opts } = {}) {
  const s = seite({
    antwort: (pfad) => (pfad === '/api/bookings' ? { status: 201, daten: ANTWORT } : { status: 200, daten: { paid: false } }), ...opts,
  });
  s.meta = [];
  s.folge = [];
  s.fenster.amMeta = { event: (n, d) => s.meta.push([n, { ...d }]), tracking: () => null };
  s.fenster.plausible = () => {};
  s.doc.createTextNode = (t) => { const k = s.doc.createElement('#text'); k.textContent = t; return k; };
  Object.defineProperty(s.location, 'href', { get: () => 'https://example.test/sofortbuchung', set: (z) => s.folge.push(['href', z, s.gemerkt]) });
  s.laden('js/sofort-kern.js');
  if (modul) s.laden('js/zahlung.js');
  if (ersatz) s.fenster.amZahlung = ersatz;
  s.laden('js/sofort-buchen.js');
  const kasten = s.doc.createElement('div');
  s.fenster.amSofortBuchen.oeffnen(kasten, AUSWAHL);
  s.form = kasten.alle((k) => k.tagName === 'FORM')[0];
  for (const feld of s.form.alle((k) => k.tagName === 'INPUT')) feld.value = GAST[feld.getAttribute('name')] || '';
  s.form.ausloesen('submit');
  await ruhe();
  return s;
}

test('gemerkt wird vor der Weiterleitung, mit den Feldern der Buchung und ohne Gastfeld', async () => {
  const s = await buchen();
  assert.deepEqual(s.folge.map((f) => f.slice(0, 2)), [['href', LINK]]);
  const { v, zeit, sprache, ...rest } = s.folge[0][2];
  assert.deepEqual(rest, { res: 'TEST-0001-1', buchung: 'TEST-0001', haus: 'MUBRIG', link: LINK,
    betrag: s.spur.posts[0].body.totalAmount, waehrung: 'CHF', gemeldet: false });
  const roh = s.lager.m.get('amZahlung.v1');
  for (const wert of Object.values(GAST)) assert.ok(!roh.includes(wert), wert);
});

test('fehlt das Modul oder wirft es, geht es trotzdem zur Zahlung', async () => {
  const kaputt = { einrichten() { throw new Error('x'); }, merken() { throw new Error('x'); } };
  for (const opts of [{ modul: false }, { modul: false, ersatz: kaputt }]) {
    const s = await buchen(opts);
    assert.deepEqual(s.folge.map((f) => f.slice(0, 2)), [['href', LINK]]);
  }
});

test('Zurueck-Taste: offener Stand, nach dem Schliessen ist das Formular wieder frei', async () => {
  const s = await buchen();
  const knopf = s.form.alle((k) => k.tagName === 'BUTTON')[0];
  assert.equal(knopf.disabled, true);
  await s.zurueckAusSpeicher();
  assert.equal(s.ansicht, 'offen');
  s.knopf('amz-zu').click();
  assert.deepEqual([s.dialog, knopf.disabled, knopf.textContent], [null, false, 'Weiter zur Zahlung · CHF 492.00']);
});

test('spaeter bezahlt: payment_completed einmal ueber amMeta, mit dem Betrag der Buchung', async () => {
  const s = await buchen({ antwort: (pfad) => (pfad === '/api/bookings' ? { status: 201, daten: ANTWORT } : { status: 200, daten: { paid: true } }) });
  s.uhr.t += 5 * MINUTE;
  await s.zurueckAusSpeicher();
  await s.zurueckAusSpeicher();
  assert.equal(s.ansicht, 'bezahlt');
  assert.deepEqual(s.meta.filter((e) => e[0] === 'payment_completed'),
    [['payment_completed', { booking_id: 'TEST-0001', total_price: s.spur.posts[0].body.totalAmount, currency: 'CHF' }]]);
});

test('Einbindung: beide Seiten laden das Modul vor ihrem Formular, die Min-Datei ist frisch', () => {
  const index = quelle('index.html');
  const sofort = quelle('sofortbuchung.html');
  assert.match(index, /js\/zahlung\.js\?v=\w+" defer><\/script>\s*<script src="\.\/js\/booking\.min\.js\?v=(?!20261121kurtaxe)\w+"/);
  assert.match(sofort, /js\/zahlung\.js\?v=\w+" defer><\/script>\s*<script src="\.\/js\/sofort-buchen\.js\?v=/);
  const min = quelle('js/booking.min.js');
  for (const alt of ['hotelmulin_payment', '10 Minuten', 'window.open']) assert.ok(!min.includes(alt), alt);
  assert.ok(min.includes('amZahlung') && min.split('CW3DCIqSpuocEJzU_84C').length === 2);
});
