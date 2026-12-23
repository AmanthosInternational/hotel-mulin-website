// Schutztests zu js/zahlung-drin.js, vor dem Modul geschrieben: genau ein Rueckfall vor dem ersten
// Zahlversuch, nie einer danach, nichts wird aus einer ungewissen Antwort freigegeben, der
// Speicher traegt nur die Felder aus K7, und der Kauf zaehlt hoechstens einmal.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ruhe, speicher, lagerMit, ok, gebucht, aktion, START_GUT, VORGANG, VORGANG_2, SITZUNG, NUMMER, BETRAG, GAST, FELDER, SPEICHER, MINUTE, START } from './zahlung-drin-stub.mjs';

const RUECKKEHR = `?zahlung=${VORGANG}&redirectResult=X6Xt%2BfGC3%21Y`;
const ablehnung = ok({ ergebnis: 'abgelehnt' });
const pruefung = ok({ ergebnis: 'pruefung' });
const UNGEWISS = { bricht: 'bricht', offen: 'offen', 500: { status: 500, daten: null }, 502: { status: 502, daten: null }, 429: { status: 429, daten: { error: 'x' } } };

for (const grund of ['aus', 'deckel', 'sonderfall']) {
  test(`rueckfall bei start 409 ${grund}: genau einmal, Dialog weg, nichts geladen`, async () => {
    const s = drin({ routen: { start: { status: 409, daten: { grund } } } });
    await s.starten();
    await s.vor(5 * MINUTE);
    assert.deepEqual([s.rueckfaelle, s.dialogDrin, s.kopf.length], [[grund], null, 0]);
    assert.deepEqual(s.ereignisse.map((e) => [e.name, e.daten]), [['zahlung_drin_rueckfall', { step: grund }]]);
  });
}

test('rueckfall bei stummem start: nach 8 Sekunden genau einmal, eine spaete Antwort bewirkt nichts', async () => {
  const s = drin({ routen: { start: 'offen' } });
  let spaet;
  const echt = s.fenster.fetch;
  s.fenster.fetch = (...a) => { echt(...a); return new Promise((gut) => { spaet = () => gut({ status: 200, json: () => Promise.resolve(START_GUT) }); }); };
  await s.starten();
  await s.vor(7900);
  assert.deepEqual([s.rueckfaelle.length, s.sicht], [0, 'zahlen']);
  await s.vor(200);
  assert.deepEqual([s.rueckfaelle.length, s.dialogDrin], [1, null]);
  spaet();
  await s.vor(MINUTE);
  assert.deepEqual([s.rueckfaelle.length, s.dialogDrin, s.kopf.length], [1, null, 0]);
});

test('rueckfall bei Netzfehler, 429, 500 und unbrauchbarer Antwort von start: je genau einmal', async () => {
  const faelle = ['bricht', { status: 429, daten: {} }, { status: 500, daten: null }, ok(null), ok({ ...START_GUT, vorgang: 'x' }),
    ok({ ...START_GUT, umgebung: 'live.example.com' }), ok({ ...START_GUT, methoden: null }), { status: 409, daten: { grund: 'neu' } }];
  for (const start of faelle) {
    const s = drin({ routen: { start } });
    await s.starten();
    await s.vor(MINUTE);
    assert.deepEqual([s.rueckfaelle.length, s.dialogDrin], [1, null], JSON.stringify(start));
  }
});

for (const sdk of ['bricht', 'stumm', 'stil', 'felder']) {
  test(`rueckfall wenn das Drop-in nicht laedt (${sdk}): genau einmal, kein Zahlversuch`, async () => {
    const s = drin({ sdk });
    await s.starten();
    await s.vor(8100);
    await s.vor(5 * MINUTE);
    assert.deepEqual([s.rueckfaelle.length, s.dialogDrin, s.wege('zahlen').length], [1, null, 0]);
  });
}

test('rueckfall auf Wunsch des Gasts nur vor dem ersten Zahlversuch', async () => {
  const s = drin();
  await s.starten();
  s.knopfDrin('andere').click();
  await s.vor(MINUTE);
  assert.deepEqual([s.rueckfaelle, s.dialogDrin], [['wahl'], null]);
});

test('ohne Speicher waere der Schutz nach dem Neuladen weg: rueckfall vor jedem Zahlversuch', async () => {
  const s = drin({ lager: speicher(true) });
  await s.starten();
  await s.vor(MINUTE);
  assert.deepEqual([s.rueckfaelle, s.wege('start').length], [['speicher'], 0]);
});

for (const [name, zahlen] of Object.entries(UNGEWISS)) {
  test(`kein rueckfall nach gesendetem Zahlversuch, Ausgang ${name}: Pruefung statt Ablehnung`, async () => {
    const s = drin({ routen: { zahlen, stand: 'bricht' } });
    await s.starten();
    await s.zahlen();
    await s.vor(30 * MINUTE);
    assert.deepEqual([s.rueckfaelle.length, s.sicht, s.wege('zahlen').length], [0, 'pruefung', 1]);
    assert.equal(s.knopfDrin('andere'), undefined);
  });
}

test('kein rueckfall nach Zahlversuch bei jedem Ergebnis, auch nicht nach der dritten Ablehnung', async () => {
  for (const ergebnis of ['abgelehnt', 'pruefung', 'nicht_verfuegbar', 'klaerung', 'gebucht', 'unbekannt', undefined]) {
    const s = drin({ routen: { zahlen: ok({ ergebnis }), stand: ok({ ergebnis }) } });
    await s.starten();
    await s.zahlen();
    for (let i = 0; i < 4 && s.knopfDrin('nochmals'); i += 1) { s.knopfDrin('nochmals').click(); await ruhe(); await ruhe(); await s.zahlen(); }
    await s.vor(30 * MINUTE);
    assert.equal(s.knopfDrin('andere'), undefined, String(ergebnis));
    s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
    await s.vor(MINUTE);
    assert.equal(s.rueckfaelle.length, 0, String(ergebnis));
    assert.ok(s.wege('zahlen').length <= 3, String(ergebnis));
  }
});

test('kein rueckfall und kein neuer Vorgang nach dem Neuladen, solange der alte Versuch ungewiss ist', async () => {
  for (const stand of ['bricht', pruefung, aktion, { status: 500, daten: null }, ok({ ergebnis: 'klaerung' })]) {
    const s = drin({ lager: lagerMit(), einrichten: false, routen: { stand } });
    s.drin.einrichten({ api: 'https://api.example.test' });
    await ruhe();
    s.knopfDrin('zu').click();
    await s.starten();
    await s.vor(30 * MINUTE);
    assert.deepEqual([s.wege('start').length, s.rueckfaelle.length], [0, 0], JSON.stringify(stand));
    assert.ok(['pruefung', 'klaerung'].includes(s.sicht), s.sicht);
  }
});

test('eine einzelne abgelehnt-Antwort nach Netzfehler gibt nichts frei, erst die zweite nach 10 Sekunden', async () => {
  const s = drin({ routen: { zahlen: 'bricht', stand: ablehnung } });
  await s.starten();
  await s.zahlen();
  await s.vor(2500);
  assert.deepEqual([s.wege('stand').length, s.sicht, s.stand.vorgang], [1, 'pruefung', VORGANG]);
  await s.vor(9000);
  assert.deepEqual([s.sicht, s.knopfDrin('nochmals')], ['pruefung', undefined]);
  await s.vor(2000);
  const zeiten = s.wege('stand').map((p) => p.t);
  assert.ok(zeiten.length === 2 && zeiten[1] - zeiten[0] >= 10000, String(zeiten));
  assert.equal(s.sicht, 'abgelehnt');
});

test('dazwischen eine andere Antwort: die Zaehlung beginnt neu', async () => {
  const folge = [ablehnung, pruefung, ablehnung, ablehnung];
  const s = drin({ routen: { zahlen: 'bricht', stand: (b, nr) => folge[Math.min(nr, 4) - 1] } });
  await s.starten();
  await s.zahlen();
  while (s.wege('stand').length < 3) { await s.vor(1000); assert.equal(s.sicht, 'pruefung'); }
  assert.equal(s.sicht, 'pruefung');
  await s.vor(11000);
  assert.equal(s.sicht, 'abgelehnt');
});

test('neuer Versuch nach ungewissem Ausgang: derselbe Vorgang, dieselbe Sitzung, kein zweites start', async () => {
  const s = drin({ routen: { zahlen: (b, nr) => (nr === 1 ? 'bricht' : gebucht), stand: ablehnung } });
  await s.starten();
  await s.zahlen();
  await s.vor(MINUTE);
  s.knopfDrin('nochmals').click();
  await ruhe(); await ruhe();
  await s.zahlen();
  const z = s.wege('zahlen').map((p) => [p.body.vorgang, p.body.sitzung]);
  assert.equal(z.length, 2);
  assert.deepEqual(z[0], z[1]);
  assert.deepEqual([s.wege('start').length, s.sicht, z[0][0]], [1, 'gebucht', VORGANG]);
});

test('aktion und pruefung heissen nie abgelehnt', async () => {
  for (const stand of [aktion, pruefung, ok({ ergebnis: 'aktion' })]) {
    const s = drin({ suche: RUECKKEHR, routen: { details: stand, stand } });
    for (let i = 0; i < 40; i += 1) { await s.vor(15000); assert.equal(s.sicht, 'pruefung'); }
    assert.ok(!s.namen().includes('zahlung_drin_abgelehnt'));
  }
});

test('der Vorgang ist gespeichert, bevor der Zahlversuch hinausgeht', async () => {
  let beim;
  const s = drin({ routen: { zahlen: () => { beim = s.stand; return 'offen'; } } });
  await s.starten();
  assert.equal(s.stand.vorgang, '');
  await s.zahlen();
  assert.deepEqual([beim.vorgang, beim.gemeldet, beim.betrag], [VORGANG, false, BETRAG]);
});

test('Doppelklick auf den Zahlknopf: ein Zahlversuch', async () => {
  const s = drin({ routen: { zahlen: 'offen' } });
  await s.starten();
  const k = s.zahlknopf();
  k.click(); k.click(); k.click();
  await s.vor(30000);
  assert.equal(s.wege('zahlen').length, 1);
});

test('zweiter Tab: hat ein anderer Tab schon gezahlt, sendet dieser keinen Zahlversuch', async () => {
  const lager = speicher();
  let nr = 0;
  const start = () => { nr += 1; return ok({ ...START_GUT, vorgang: nr === 1 ? VORGANG : VORGANG_2 }); };
  const a = drin({ lager, routen: { start } });
  const b = drin({ lager, routen: { start } });
  await a.starten();
  await b.starten();
  await b.zahlen();
  assert.equal(b.sicht, 'gebucht');
  await a.zahlen();
  assert.deepEqual([a.wege('zahlen').length, a.wege('stand').map((p) => p.body)], [0, [{ vorgang: VORGANG_2 }]]);
  assert.equal(a.sicht, 'gebucht');
});

test('der Speicher traegt genau die Felder aus K7 und keine Angabe zur Person', async () => {
  for (const zahlen of ['offen', gebucht, ablehnung, 'bricht', aktion]) {
    const s = drin({ routen: { zahlen } });
    await s.starten();
    const pruefe = () => {
      assert.deepEqual([...s.lager.m.keys()], [SPEICHER]);
      assert.deepEqual(Object.keys(s.stand).sort(), FELDER);
      for (const wert of [...Object.values(GAST), '2027-02-14']) assert.ok(!s.lager.m.get(SPEICHER).includes(wert), wert);
      assert.deepEqual([s.spur.sitzung.m.size, s.doc.cookie], [0, '']);
    };
    pruefe();
    await s.zahlen();
    pruefe();
  }
});

test('payment_completed und booking_confirmed hoechstens einmal: zwei Tabs, zwei Besuche, zweimal gefragt', async () => {
  const lager = lagerMit();
  const a = drin({ lager, suche: RUECKKEHR });
  const b = drin({ lager });
  await ruhe();
  const c = drin({ lager, suche: RUECKKEHR });
  await ruhe();
  const d = drin({ lager });
  await ruhe();
  const alle = [a, b, c, d].flatMap((s) => s.namen());
  for (const name of ['payment_completed', 'booking_confirmed', 'zahlung_drin_ok']) assert.equal(alle.filter((n) => n === name).length, 1, name);
  assert.deepEqual([a.sicht, c.sicht, d.dialogDrin], ['gebucht', 'gebucht', null]);
});

test('gemeldet steht im Speicher, bevor gemeldet wird; Betrag in Franken und Nummer der Buchung', async () => {
  const s = drin({ hakenWirft: true });
  await s.starten();
  await s.zahlen();
  const kauf = s.ereignisse.filter((e) => ['payment_completed', 'booking_confirmed'].includes(e.name));
  assert.equal(kauf.length, 2);
  for (const e of kauf) {
    assert.equal(e.gemerkt.gemeldet, true, e.name);
    assert.deepEqual(e.daten, { booking_id: NUMMER, total_price: 472.8, currency: 'CHF' }, e.name);
  }
  assert.equal(s.sicht, 'gebucht');
});

test('laesst sich gemeldet nicht speichern, wird nicht gemeldet', async () => {
  const lager = lagerMit();
  const echt = lager.setItem;
  lager.setItem = () => { throw new Error('QuotaExceededError'); };
  const s = drin({ lager, suche: RUECKKEHR });
  await ruhe();
  assert.deepEqual([s.sicht, s.namen()], ['gebucht', []]);
  lager.setItem = echt;
});

test('nie gebucht ohne Buchungsnummer, und kein Kauf ohne gebucht', async () => {
  for (const daten of [{ ergebnis: 'gebucht' }, { ergebnis: 'gebucht', buchung: '' }, { ergebnis: 'gebucht', buchung: '<b>1</b>' }, { ergebnis: 'klaerung', buchung: NUMMER }, { ergebnis: 'pruefung', buchung: NUMMER }]) {
    const s = drin({ routen: { zahlen: ok(daten), stand: ok(daten) } });
    await s.starten();
    await s.zahlen();
    await s.vor(10 * MINUTE);
    assert.notEqual(s.sicht, 'gebucht', JSON.stringify(daten));
    assert.ok(!s.namen().includes('payment_completed') && !s.namen().includes('booking_confirmed'), JSON.stringify(daten));
  }
});

test('ein verfaelschter oder alter Zustand loest nichts aus', async () => {
  for (const mehr of [{ v: 2 }, { vorgang: 'x' }, { vorgang: 7 }, { sitzung: '' }, { haus: 'TEST' }, { betrag: 1.5 }, { gemeldet: 'ja' }, { mehr: 1 }, { zeit: START - 25 * 60 * MINUTE }]) {
    const s = drin({ lager: lagerMit(mehr) });
    await ruhe();
    assert.deepEqual([s.spur.posts.length, s.dialogDrin, s.lager.m.size], [0, null, 0], JSON.stringify(mehr));
  }
});

test('zahlt der Gast, bevor das Drop-in bereit meldet, greift der Ladewaechter nicht mehr', async () => {
  const s = drin({ sdk: 'felder', routen: { zahlen: 'offen' } });
  await s.starten();
  await s.vor(4000);
  await s.zahlen();
  await s.vor(20000);
  assert.deepEqual([s.sicht, s.rueckfaelle.length, s.wege('zahlen').length], ['zahlen', 0, 1]);
});

test('zweiter Tab abgelehnt: dieser zahlt danach seinen eigenen Vorgang, ohne im Kreis zu fragen', async () => {
  const lager = speicher();
  const a = drin({ lager, routen: { stand: ablehnung } });
  const b = drin({ lager, routen: { start: ok({ ...START_GUT, vorgang: VORGANG_2 }), zahlen: ablehnung } });
  await a.starten();
  await b.starten();
  await b.zahlen();
  await a.zahlen();
  await a.vor(12000);
  assert.deepEqual([a.sicht, a.wege('zahlen').length], ['zahlen', 0]);
  await a.zahlen();
  assert.deepEqual([a.sicht, a.wege('zahlen').map((p) => p.body.vorgang)], ['gebucht', [VORGANG]]);
});

test('Zurueck-Taste von der Bank: nachfragen statt eingefrorener Dialog, auch wenn der Kauf schon gemeldet ist', async () => {
  for (const gemeldet of [false, true]) {
    const s = drin({ routen: { zahlen: aktion, stand: gemeldet ? gebucht : pruefung } });
    await s.starten();
    await s.zahlen();
    assert.deepEqual(s.spur.ziele, ['https://bank.example.test/3ds']);
    s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
    assert.equal(s.sicht, 'zahlen');
    if (gemeldet) s.lager.m.set(SPEICHER, JSON.stringify({ ...s.stand, gemeldet: true }));
    await s.zurueckAusSpeicher();
    assert.equal(s.sicht, gemeldet ? 'gebucht' : 'pruefung');
    assert.deepEqual([s.rueckfaelle.length, s.namen().includes('payment_completed')], [0, false]);
  }
});

test('400 und 403 auf zahlen: Fehler mit neuer Suche, keine Nachfrage, kein rueckfall; erst das Schliessen vergisst', async () => {
  for (const status of [400, 403]) {
    const s = drin({ routen: { zahlen: { status, daten: { error: 'x' } } } });
    await s.starten();
    await s.zahlen();
    await s.vor(10 * MINUTE);
    assert.deepEqual([s.sicht, s.wege('stand').length, s.rueckfaelle.length, s.stand.vorgang], ['fehler', 0, 0, VORGANG]);
    s.knopfDrin('neu').click();
    assert.deepEqual([s.stand.vorgang, s.neuGeladen, s.dialogDrin], ['', 1, null]);
  }
});

test('nach geklaerter Ablehnung und Abbruch bleibt die Sitzung, der neue Vorgang ist ein anderer', async () => {
  const s = drin({ routen: { zahlen: ablehnung, start: (b, nr) => ok({ ...START_GUT, vorgang: nr === 1 ? VORGANG : VORGANG_2 }) } });
  await s.starten();
  await s.zahlen();
  assert.deepEqual([s.sicht, s.stand.vorgang], ['abgelehnt', VORGANG]);
  s.knopfDrin('zu').click();
  assert.equal(s.stand.vorgang, '');
  await s.starten();
  const sitzungen = s.wege('start').map((p) => p.body.sitzung);
  assert.deepEqual([sitzungen.length, sitzungen[0] === sitzungen[1], s.sicht], [2, true, 'zahlen']);
});

test('nach dem Neuladen gibt auch ein alter Vorgang erst mit der zweiten Ablehnung den Weg frei', async () => {
  const s = drin({ lager: lagerMit(), einrichten: false, routen: { stand: ablehnung } });
  s.drin.einrichten({ api: 'https://api.example.test' });
  s.knopfDrin('zu').click();
  await s.starten();
  assert.deepEqual([s.wege('start').length, s.sicht], [0, 'pruefung']);
  await s.vor(12000);
  assert.deepEqual([s.wege('start').length, s.sicht, s.wege('start')[0].body.sitzung], [1, 'zahlen', SITZUNG]);
});

test('zweiter Versuch: faellt das Drop-in oder der Speicher aus, gibt es trotzdem keinen rueckfall', async () => {
  for (const ausfall of ['felder', 'speicher']) {
    const s = drin({ routen: { zahlen: ablehnung } });
    await s.starten();
    await s.zahlen();
    if (ausfall === 'felder') s.fenster.__adyenDoubleStumm = true;
    s.knopfDrin('nochmals').click();
    await ruhe(); await ruhe();
    if (ausfall === 'speicher') { s.lager.setItem = () => { throw new Error('QuotaExceededError'); }; await s.zahlen(); }
    await s.vor(9000);
    assert.deepEqual([s.sicht, s.rueckfaelle.length, s.wege('zahlen').length], ['fehler', 0, 1], ausfall);
  }
});

test('schliesst der Gast waehrend start oder waehrend des Ladens, oeffnet keine spaete Antwort den Dialog wieder', async () => {
  for (const wann of ['start', 'laden']) {
    const s = drin({ sdk: wann === 'laden' ? 'stumm' : 'ok' });
    let spaet;
    const echt = s.fenster.fetch;
    if (wann === 'start') s.fenster.fetch = (...a) => new Promise((gut) => { spaet = () => gut(echt(...a)); });
    await s.starten();
    s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
    if (spaet) spaet(); else s.kopf.forEach((el) => el.onload && (el.tagName === 'LINK' || (s.laden('tests/zahlung-drin-adyen-double.js'), true)) && el.onload());
    await s.vor(MINUTE);
    assert.deepEqual([s.dialogDrin, s.rueckfaelle.length], [null, 0], wann);
  }
});

test('nach gebucht beginnt die naechste Buchung mit neuer Sitzung, im selben Besuch und nach dem Neuladen', async () => {
  const lager = speicher();
  const a = drin({ lager });
  await a.starten();
  await a.zahlen();
  a.knopfDrin('zu').click();
  await a.starten();
  const [erste, zweite] = a.wege('start').map((p) => p.body.sitzung);
  assert.notEqual(erste, zweite);
  await a.zahlen();
  const b = drin({ lager });
  await b.starten();
  assert.ok(![erste, zweite].includes(b.wege('start')[0].body.sitzung));
});

test('Rueckkehr: die erste details-Anfrage geht verloren, die zweite fuehrt zu gebucht', async () => {
  for (const erste of ['bricht', { status: 502, daten: null }, { status: 429, daten: {} }]) {
    const s = drin({ lager: lagerMit(), suche: RUECKKEHR, routen: { details: (b, nr) => (nr === 1 ? erste : gebucht), stand: pruefung } });
    await s.vor(1900);
    assert.deepEqual([s.sicht, s.wege('details').length], ['pruefung', 1]);
    await s.vor(200);
    const [a, b] = s.wege('details').map((p) => p.body);
    assert.deepEqual(a, { vorgang: VORGANG, details: { redirectResult: 'X6Xt+fGC3!Y' } });
    assert.deepEqual([b, s.sicht, s.wege('stand').length], [a, 'gebucht', 0]);
    assert.equal(s.namen().filter((n) => n === 'payment_completed').length, 1);
  }
});

test('Rueckkehr ohne Antwort: Adresse sofort sauber, dreimal dasselbe Ergebnis nachgereicht, danach nur noch stand', async () => {
  for (const [name, details] of Object.entries(UNGEWISS)) {
    const lager = lagerMit();
    const s = drin({ lager, suche: `${RUECKKEHR}&utm_source=x`, routen: { details, stand: pruefung } });
    assert.equal(s.location.search, '?utm_source=x', name);
    await s.vor(10 * MINUTE);
    if (s.knopfDrin('pruefen')) s.knopfDrin('pruefen').click();
    await s.zurueckAusSpeicher();
    await s.vor(5 * MINUTE);
    const wege = s.wege('details');
    const warten = name === 'offen' ? 60000 : 0;
    assert.deepEqual(wege.slice(1).map((p, i) => Math.round((p.t - wege[i].t - warten) / 1000)), [2, 5, 10], name);
    assert.equal(new Set(wege.map((p) => JSON.stringify(p.body))).size, 1, name);
    assert.ok(s.wege('stand').length > 1 && s.wege('stand')[0].t > wege[3].t, name);
    assert.equal(s.sicht, 'pruefung', name);
    // Das Ergebnis der Bank steht nur im Arbeitsspeicher: nach dem Neuladen ist es weg, der Vorgang nicht.
    assert.ok(![...lager.m.values()].join().includes('X6Xt'), name);
    const neu = drin({ lager, suche: s.location.search, routen: { stand: gebucht } });
    await ruhe();
    assert.deepEqual([neu.wege('details').length, neu.wege('stand').length, neu.sicht], [0, 1, 'gebucht'], name);
  }
});

test('Rueckkehr mit auswertbarer Antwort: details geht genau einmal hinaus', async () => {
  const faelle = [pruefung, aktion, ok({ ergebnis: 'gebucht' }), ...[400, 403, 404].map((status) => ({ status, daten: {} }))];
  for (const details of faelle) {
    const s = drin({ lager: lagerMit(), suche: RUECKKEHR, routen: { details, stand: pruefung } });
    await s.vor(5 * MINUTE);
    assert.deepEqual([s.wege('details').length, s.sicht], [1, 'pruefung'], JSON.stringify(details));
    assert.ok(s.wege('stand').length > 1);
  }
});

test('Rueckkehr: schliesst der Gast vor der Zustellung, bleibt das Ergebnis der Bank fuer den naechsten Klick', async () => {
  const s = drin({ lager: lagerMit(), suche: RUECKKEHR, routen: { details: (b, nr) => (nr === 1 ? 'bricht' : gebucht), stand: pruefung } });
  await ruhe();
  s.knopfDrin('zu').click();
  await s.vor(5 * MINUTE);
  assert.deepEqual([s.sicht, s.wege('details').length], [null, 1]);
  await s.starten();
  const [a, b] = s.wege('details').map((p) => p.body);
  assert.deepEqual([b, s.sicht, s.wege('start').length], [a, 'gebucht', 0]);
});
