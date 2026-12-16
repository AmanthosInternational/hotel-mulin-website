// Ablauf von js/zahlung.js mit gestellter Uhr: Zustaende, Abfragen, Ereignis, Dialog.
import test from 'node:test';
import assert from 'node:assert/strict';
import { eingerichtet, rueckkehr, ruhe, speicher, DATEN, LINK, API, MINUTE, START } from './zahlung-stub.mjs';

const BEZAHLT = () => ({ status: 200, daten: { paid: true, balance: 0 } });
const OFFEN = () => ({ status: 200, daten: { paid: false, balance: -472.8 } });
const STORNO = (daten) => (pfad) => (pfad === '/api/cancel-booking' ? { status: 200, daten } : OFFEN());
const T = (s, name) => s.modul.KONFIG.texte.de[name];

test('starten: merkt, zeigt die Weiterleitung und geht im selben Tab zur Zahlung', () => {
  const s = eingerichtet();
  assert.equal(s.modul.starten(DATEN), true);
  assert.equal(s.ansicht, 'weiterleitung');
  assert.deepEqual(s.spur.ziele, [LINK]);
  assert.equal(s.gemerkt.gemeldet, false);
  assert.equal(s.spur.posts.length, 0);
  s.knopf(T(s, 'knopf_zahlen')).click();
  assert.deepEqual(s.spur.ziele, [LINK, LINK]);
});

test('Besuch ohne alles: kein Dialog, keine Abfrage', async () => {
  const s = eingerichtet({ suche: '?utm_source=x' });
  await ruhe();
  assert.deepEqual([s.dialog, s.spur.posts.length, s.location.search], [null, 0, '?utm_source=x']);
});

test('Rueckkehr bezahlt: eine Abfrage, Bestaetigung, Adresse sauber', async () => {
  const s = await rueckkehr({ suche: '?lang=de&payment=return', antwort: BEZAHLT });
  assert.equal(s.ansicht, 'bezahlt');
  assert.deepEqual(s.spur.posts.map((p) => [p.url, p.body]), [[API + '/api/check-payment', { reservationId: 'TEST-0001-1', bookingId: 'TEST-0001' }]]);
  assert.equal(s.location.search, '?lang=de');
});

// Geaendert mit V4 (Freigabe K-3356 a): frueher stand nach der Rueckkehr bis zu zwei Minuten
// "pruefung" ohne Knopf. Jetzt steht "offen" schon nach der ersten Antwort; die uebrigen
// Abfragen laufen still weiter, Anzahl und Abstand bleiben wie bisher.
test('Rueckkehr unbezahlt: offen mit Knoepfen nach der ersten Abfrage, still bis 12 Abfragen im Abstand von 10 Sekunden', async () => {
  const s = await rueckkehr({ antwort: OFFEN });
  assert.equal(s.ansicht, 'offen');
  assert.equal(s.zahlungsfragen.length, 1);
  for (const name of ['knopf_zahlen', 'knopf_pruefen', 'knopf_storno']) assert.ok(s.knopf(T(s, name)), name);
  assert.ok(s.dialog.textContent.includes(T(s, 'hinweis_offen')));
  const dialog = s.dialog;
  await s.vor(5 * MINUTE);
  const zeiten = s.zahlungsfragen.map((p) => p.t);
  assert.equal(zeiten.length, 12);
  zeiten.slice(1).forEach((t, i) => assert.ok(t - zeiten[i] >= 10000, String(t - zeiten[i])));
  // Still heisst: derselbe Dialog, kein Neuaufbau, der Fokus springt nicht.
  assert.deepEqual([s.ansicht, s.dialog === dialog], ['offen', true]);
});

test('Rueckkehr unbezahlt, dann im Hintergrund bezahlt: Wechsel auf bezahlt, ein Ereignis, keine weitere Abfrage', async () => {
  let n = 0;
  const s = await rueckkehr({ antwort: () => { n += 1; return n >= 3 ? BEZAHLT() : OFFEN(); } });
  assert.equal(s.ansicht, 'offen');
  await s.vor(20000);
  assert.deepEqual([s.ansicht, s.zahlungsfragen.length], ['bezahlt', 3]);
  await s.vor(5 * MINUTE);
  assert.equal(s.zahlungsfragen.length, 3);
  assert.deepEqual(s.ereignisse.map((e) => e.name), ['payment_completed']);
});

test('Rueckkehr unbezahlt, dann im Hintergrund storniert: Wechsel auf storniert', async () => {
  let n = 0;
  const s = await rueckkehr({ antwort: () => { n += 1; return n >= 2 ? { status: 200, daten: { paid: false, reason: 'cancelled' } } : OFFEN(); } });
  await s.vor(10000);
  assert.deepEqual([s.ansicht, s.ereignisse.length], ['storniert', 0]);
});

test('stille Abfrage endet, sobald der Gast handelt oder die Frist ablaeuft', async () => {
  const s = await rueckkehr({ antwort: OFFEN });
  s.knopf(T(s, 'knopf_storno')).click();
  await s.vor(5 * MINUTE);
  assert.deepEqual([s.ansicht, s.zahlungsfragen.length], ['storno_frage', 1]);

  const p = await rueckkehr({ antwort: OFFEN });
  p.knopf(T(p, 'knopf_pruefen')).click();
  await p.vor(5 * MINUTE);
  assert.deepEqual([p.ansicht, p.zahlungsfragen.length], ['offen', 2]);

  const spaet = await rueckkehr({ nachMin: 84, antwort: OFFEN });
  assert.equal(spaet.ansicht, 'offen');
  await spaet.vor(5 * MINUTE);
  assert.equal(spaet.ansicht, 'abgelaufen');
  assert.ok(spaet.zahlungsfragen.length <= 7, String(spaet.zahlungsfragen.length));
});

test('Zurueck-Taste oder neuer Besuch: genau eine Abfrage, dann offen mit Uhrzeit und 90 Minuten', async () => {
  const s = await rueckkehr({ suche: '', antwort: OFFEN });
  await s.vor(MINUTE);
  assert.equal(s.spur.posts.length, 1);
  assert.equal(s.ansicht, 'offen');
  const ende = new Date(s.gemerkt.zeit + 85 * MINUTE).toLocaleTimeString('de', { hour: '2-digit', minute: '2-digit' });
  assert.ok(s.dialog.textContent.includes('bis ' + ende) && s.dialog.textContent.includes('90 Minuten'));
  s.knopf(T(s, 'knopf_zahlen')).click();
  assert.deepEqual([s.ansicht, s.spur.ziele], ['weiterleitung', [LINK]]);
});

test('pageshow aus dem Zwischenspeicher prueft erneut, ohne persisted nicht', async () => {
  const s = eingerichtet({ antwort: OFFEN });
  s.modul.starten(DATEN);
  s.fenster.hoerer.pageshow.forEach((f) => f({ persisted: false }));
  await ruhe();
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['weiterleitung', 0]);
  await s.zurueckAusSpeicher();
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['offen', 1]);
  s.modul.einrichten({ api: API });
  assert.equal(s.fenster.hoerer.pageshow.length, 1);
});

test('Status pruefen wartet den Mindestabstand ab', async () => {
  const s = await rueckkehr({ suche: '', antwort: OFFEN });
  s.knopf(T(s, 'knopf_pruefen')).click();
  await ruhe();
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['pruefung', 1]);
  await s.vor(9999);
  assert.equal(s.spur.posts.length, 1);
  await s.vor(1);
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['offen', 2]);
});

test('ab Minute 85 abgelaufen ohne Bezahlknopf, auch bei offener Seite', async () => {
  const spaet = await rueckkehr({ suche: '', nachMin: 85, antwort: OFFEN });
  assert.equal(spaet.ansicht, 'abgelaufen');
  assert.equal(spaet.knopf(T(spaet, 'knopf_zahlen')), undefined);
  const s = await rueckkehr({ suche: '', nachMin: 84, antwort: OFFEN });
  assert.equal(s.ansicht, 'offen');
  await s.vor(MINUTE);
  assert.equal(s.ansicht, 'abgelaufen');
  s.knopf(T(s, 'knopf_neu')).click();
  assert.deepEqual([s.dialog, s.gemerkt, s.resets], [null, null, 1]);
});

test('spaet zurueck und doch bezahlt: Bestaetigung, nicht abgelaufen', async () => {
  assert.equal((await rueckkehr({ suche: '', nachMin: 200, antwort: BEZAHLT })).ansicht, 'bezahlt');
});

test('nach 24 Stunden ist alles vergessen', async () => {
  const s = await rueckkehr({ suche: '', nachMin: 24 * 60, antwort: OFFEN });
  assert.deepEqual([s.dialog, s.spur.posts.length, s.gemerkt], [null, 0, null]);
});

test('Rueckkehr ohne Zustand (Link aus der Mail): Dank ohne Behauptung, keine Abfrage, kein Ereignis', async () => {
  const s = eingerichtet({ suche: '?payment=return', hash: '#booking' });
  await s.vor(MINUTE);
  assert.deepEqual([s.ansicht, s.spur.posts.length, s.ereignisse.length], ['dank', 0, 0]);
  assert.deepEqual([s.location.search, s.location.hash], ['', '#booking']);
  assert.ok(!/erfolgreich|bestätigt/.test(s.dialog.textContent));
});

test('nur genau payment=return zaehlt als Rueckkehr', () => {
  for (const suche of ['?payment=returned', '?xpayment=return', '?payment=1', '?a=payment=return']) {
    const s = eingerichtet({ suche });
    assert.deepEqual([s.dialog, s.location.search], [null, suche]);
  }
});

test('payment_completed hoechstens einmal ueber Neuladen, Zurueck, Knopf und zweiten Tab', async () => {
  const eins = await rueckkehr({ antwort: BEZAHLT });
  await eins.zurueckAusSpeicher();
  const neu = eingerichtet({ lager: eins.lager, uhr: eins.uhr, suche: '?payment=return', antwort: BEZAHLT });
  const besuch = eingerichtet({ lager: eins.lager, uhr: eins.uhr, antwort: BEZAHLT });
  await ruhe();
  assert.deepEqual([neu.ansicht, besuch.dialog], ['bezahlt', null]);
  const alle = [eins, neu, besuch];
  assert.deepEqual(alle.map((s) => s.spur.posts.length), [1, 0, 0]);
  assert.deepEqual(alle.flatMap((s) => s.ereignisse.map((e) => [e.name, e.daten])), [
    ['payment_completed', { booking_id: 'TEST-0001', total_price: 472.8, currency: 'CHF' }],
  ]);
  assert.equal(eins.ereignisse[0].gemerkt.gemeldet, true);
});

test('zwei Tabs warten gleichzeitig: trotzdem nur ein Ereignis', async () => {
  const a = await rueckkehr({ suche: '', antwort: OFFEN });
  let bezahlt = false;
  const frage = () => (bezahlt ? BEZAHLT() : OFFEN());
  const b = eingerichtet({ lager: a.lager, uhr: a.uhr, antwort: frage });
  const c = eingerichtet({ lager: a.lager, uhr: a.uhr, antwort: frage });
  await ruhe();
  bezahlt = true;
  for (const s of [b, c]) { s.knopf(T(s, 'knopf_pruefen')).click(); await s.vor(10000); }
  assert.deepEqual([b.ansicht, c.ansicht], ['bezahlt', 'bezahlt']);
  assert.equal(b.ereignisse.length + c.ereignisse.length, 1);
});

test('wirft die Messung, steht gemeldet schon und die Bestaetigung erscheint', async () => {
  const s = await rueckkehr({ antwort: BEZAHLT, hakenWirft: true });
  assert.deepEqual([s.ansicht, s.gemerkt.gemeldet, s.ereignisse.length], ['bezahlt', true, 1]);
});

test('Fehler, 429 und unklare Antworten ergeben offen mit Hinweis, nie bezahlt', async () => {
  const faelle = {
    bricht: () => 'bricht', 429: () => ({ status: 429, daten: { error: 'x' } }), 500: () => ({ status: 500, daten: { paid: true } }),
    folio: () => ({ status: 200, daten: { paid: false, error: 'folio_lookup_failed' } }),
  };
  for (const [name, antwort] of Object.entries(faelle)) {
    const s = await rueckkehr({ suche: '', antwort });
    assert.equal(s.ansicht, 'offen', name);
    assert.ok(s.dialog.textContent.includes(T(s, 'hinweis_fehler')), name);
    assert.equal(s.ereignisse.length, 0, name);
  }
  for (const paid of ['true', 1, null, undefined]) {
    assert.equal((await rueckkehr({ suche: '', antwort: () => ({ status: 200, daten: { paid } }) })).ansicht, 'offen');
  }
});

test('Server meldet Storno: storniert, kein Ereignis, Schliessen vergisst den Zustand', async () => {
  const s = await rueckkehr({ antwort: () => ({ status: 200, daten: { paid: false, reason: 'cancelled' } }) });
  assert.deepEqual([s.ansicht, s.ereignisse.length], ['storniert', 0]);
  s.knopf('amz-zu').click();
  assert.deepEqual([s.dialog, s.gemerkt, s.resets], [null, null, 0]);
});

// Wer eben bezahlt hat, sieht oft noch "offen": ein Klick allein storniert deshalb nie.
function stornoBestaetigen(s) {
  const fragen = s.spur.posts.length;
  s.knopf(T(s, 'knopf_storno')).click();
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['storno_frage', fragen]);
  s.knopf(T(s, 'knopf_storno_ja')).click();
}

test('Rueckfrage vor dem Storno: Zurueck fuehrt zum offenen Stand, nichts wird gesendet', async () => {
  const s = await rueckkehr({ suche: '' });
  s.knopf(T(s, 'knopf_storno')).click();
  assert.ok(s.dialog.textContent.includes(T(s, 'text_storno_frage')));
  s.knopf(T(s, 'knopf_zurueck')).click();
  assert.deepEqual([s.ansicht, s.spur.posts.length], ['offen', 1]);
  await s.vor(85 * MINUTE);
  assert.equal(s.ansicht, 'abgelaufen');
});

test('keine Antwort: nach einer Minute endet das Warten, beim Storno wie bei der Abfrage', async () => {
  const s = await rueckkehr({ suche: '', antwort: (pfad) => (pfad === '/api/cancel-booking' ? 'offen' : OFFEN()) });
  stornoBestaetigen(s);
  await s.vor(59000);
  assert.equal(s.ansicht, 'storno_laeuft');
  await s.vor(2000);
  assert.equal(s.ansicht, 'offen');
  assert.ok(s.dialog.textContent.includes(T(s, 'hinweis_fehler')));
  const t = await rueckkehr({ suche: '', antwort: () => 'offen' });
  await t.vor(61000);
  assert.equal(t.ansicht, 'offen');
});

test('storniert behauptet nichts ueber eine Zahlung und nennt den Kontakt', async () => {
  const s = await rueckkehr({ antwort: () => ({ status: 200, daten: { paid: false, reason: 'cancelled' } }) });
  assert.ok(!/keine Zahlung/.test(s.dialog.textContent));
  assert.ok(/bereits bezahlt/.test(s.dialog.textContent) && s.dialog.textContent.includes(s.modul.KONFIG.kontakt));
});

test('Link erst spaeter geholt: die Frist laeuft ab der Buchung, eine Zeit in der Zukunft zaehlt nicht', () => {
  const s = eingerichtet();
  s.modul.starten({ ...DATEN, zeit: START - 40 * MINUTE });
  assert.equal(s.gemerkt.zeit, START - 40 * MINUTE);
  s.modul.starten({ ...DATEN, zeit: START + 5 * MINUTE });
  assert.equal(s.gemerkt.zeit, START);
});

test('Reservierung stornieren: erst laeuft, dann storniert mit dem Ereignis von heute', async () => {
  const s = await rueckkehr({ suche: '', antwort: (pfad) => (pfad === '/api/cancel-booking' ? 'offen' : OFFEN()) });
  stornoBestaetigen(s);
  await ruhe();
  assert.equal(s.ansicht, 'storno_laeuft');
  s.dialog.ausloesen('keydown', { key: 'Escape' });
  assert.equal(s.ansicht, 'storno_laeuft');

  const t = await rueckkehr({ suche: '', antwort: STORNO({ cancelled: true }) });
  stornoBestaetigen(t);
  await ruhe();
  assert.equal(t.ansicht, 'storniert');
  assert.deepEqual(t.spur.posts[1].body, { reservationId: 'TEST-0001-1', bookingId: 'TEST-0001' });
  assert.deepEqual(t.ereignisse.map((e) => [e.name, e.daten]), [
    ['booking_cancelled_no_payment', { booking_id: 'TEST-0001', reservation_id: 'TEST-0001-1' }],
  ]);
});

test('Storno scheitert: offen mit Hinweis; Server sagt bezahlt: der Zahlungsstand entscheidet', async () => {
  const s = await rueckkehr({ suche: '', antwort: STORNO({ cancelled: false, reason: 'error' }) });
  stornoBestaetigen(s);
  await ruhe();
  assert.equal(s.ansicht, 'offen');
  assert.ok(s.dialog.textContent.includes(T(s, 'hinweis_fehler')));

  let gefragt = 0;
  const t = await rueckkehr({ suche: '', antwort: (pfad) => {
    if (pfad === '/api/cancel-booking') return { status: 200, daten: { cancelled: false, reason: 'paid' } };
    gefragt += 1;
    return gefragt > 1 ? BEZAHLT() : OFFEN();
  } });
  stornoBestaetigen(t);
  await t.vor(10000);
  assert.deepEqual([t.ansicht, t.ereignisse.length], ['bezahlt', 1]);
});

test('Antwort nach dem Schliessen oeffnet nichts mehr', async () => {
  let loesen;
  const s = await rueckkehr({ antwort: () => 'offen' });
  s.fenster.fetch = () => new Promise((r) => { loesen = r; });
  s.knopf('amz-zu').click();
  await s.zurueckAusSpeicher();
  await s.vor(10000);
  assert.equal(s.ansicht, 'pruefung');
  s.dialog.ausloesen('keydown', { key: 'Escape' });
  loesen({ ok: true, json: () => Promise.resolve({ paid: false }) });
  await s.vor(MINUTE);
  assert.equal(s.dialog, null);
});

test('eine andere Reservierung im zweiten Tab bleibt gemerkt', async () => {
  const a = await rueckkehr({ suche: '', antwort: OFFEN });
  a.lager.m.set('amZahlung.v1', JSON.stringify({ ...a.gemerkt, res: 'TEST-0002-1', buchung: 'TEST-0002' }));
  a.uhr.t += 85 * MINUTE;
  a.knopf(T(a, 'knopf_zahlen')).click();
  assert.equal(a.ansicht, 'abgelaufen');
  a.knopf('amz-zu').click();
  assert.equal(a.gemerkt.buchung, 'TEST-0002');
});

test('gesperrter Speicher: Zurueck-Taste zeigt den Stand trotzdem', async () => {
  const s = eingerichtet({ lager: speicher(true), antwort: OFFEN });
  s.modul.starten(DATEN);
  await s.zurueckAusSpeicher();
  assert.equal(s.ansicht, 'offen');
});

test('Dialog: beschriftet, Fokus innen, Tab bleibt im Dialog, Escape schliesst und gibt den Fokus zurueck', async () => {
  const s = await rueckkehr({ suche: '', antwort: OFFEN });
  const dialog = s.dialog.firstChild;
  assert.deepEqual(['role', 'aria-modal', 'aria-labelledby', 'aria-describedby'].map((n) => dialog.getAttribute(n)), ['dialog', 'true', 'amzTitel', 'amzText']);
  assert.equal(dialog.kinder.find((k) => k.id === 'amzText').getAttribute('aria-live'), 'polite');
  assert.equal(s.doc.activeElement, dialog);
  const knoepfe = s.dialog.querySelectorAll('button, a');
  assert.ok(knoepfe.filter((k) => k.tagName === 'BUTTON').every((k) => k.type === 'button'));
  const letzter = knoepfe[knoepfe.length - 1];
  letzter.focus();
  assert.equal(s.dialog.ausloesen('keydown', { key: 'Tab', shiftKey: false }).defaultPrevented, true);
  assert.equal(s.doc.activeElement, knoepfe[0]);
  s.dialog.ausloesen('keydown', { key: 'Tab', shiftKey: true });
  assert.equal(s.doc.activeElement, letzter);
  dialog.focus();
  s.dialog.ausloesen('keydown', { key: 'Tab', shiftKey: true });
  assert.equal(s.doc.activeElement, letzter);
  s.dialog.ausloesen('keydown', { key: 'Escape' });
  assert.deepEqual([s.dialog, s.doc.activeElement, s.gemerkt.buchung], [null, s.doc.body, 'TEST-0001']);
});

test('die Sprache der Buchung gilt, eine unbekannte faellt auf Englisch', async () => {
  const en = await rueckkehr({ suche: '', antwort: OFFEN });
  en.lager.m.set('amZahlung.v1', JSON.stringify({ ...en.gemerkt, sprache: 'en' }));
  const s = eingerichtet({ lager: en.lager, uhr: en.uhr, antwort: OFFEN });
  await ruhe();
  assert.ok(s.dialog.textContent.includes('not paid yet'));
  assert.ok(eingerichtet({ suche: '?payment=return', sprache: 'xx' }).dialog.textContent.includes('Thank you'));
});
