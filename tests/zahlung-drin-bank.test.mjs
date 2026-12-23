// js/zahlung-drin.js, zurueck von der Bank ohne Ergebnis: stand sagt bank: true, der Gast darf den
// Vorgang aufgeben. Frei ist der Weg nur mit abgelehnt auf den Abbruch selbst; die Sitzung bleibt,
// an ihr haengt der Schutz vor zwei Buchungen. Vor dem Einbau geschrieben und rot gefahren.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ruhe, lagerMit, ok, gebucht, aktion, BODY, START_GUT, VORGANG, VORGANG_2, SITZUNG, NUMMER, MINUTE } from './zahlung-drin-stub.mjs';

const RUECKKEHR = `?zahlung=${VORGANG}&redirectResult=X6Xt%2BfGC3%21Y`;
const ablehnung = ok({ ergebnis: 'abgelehnt' });
const pruefung = ok({ ergebnis: 'pruefung' });
const beiDerBank = ok({ ergebnis: 'pruefung', bank: true });
const NEU = ok({ ...START_GUT, vorgang: VORGANG_2 });
// stand mit und ohne Abbruch getrennt; der Wert ist eine Antwort oder eine Funktion (body, nr).
const weg = (abbruch, stand = beiDerBank) => {
  let nr = 0;
  return { start: NEU, stand: (body, n) => {
    const a = body.abbrechen ? abbruch : stand;
    if (body.abbrechen) nr += 1;
    return typeof a === 'function' ? a(body, body.abbrechen ? nr : n) : a;
  } };
};
const abbrueche = (s) => s.wege('stand').filter((p) => 'abbrechen' in p.body);
const fragen = (s) => s.wege('stand').length - abbrueche(s).length;

// Naechster Besuch mit offenem Vorgang im Speicher.
async function amBankschalter(abbruch, mehr = {}) {
  const s = drin({ lager: lagerMit(), routen: weg(abbruch, mehr.stand), ...mehr.opts });
  await ruhe();
  return s;
}
const druecken = async (s, name = 'abbrechen') => { s.knopfDrin(name).click(); await ruhe(); await ruhe(); };

test('bank: Titel, Text und zwei Knoepfe in de und en, woertlich', async () => {
  const s = await amBankschalter(ablehnung);
  assert.equal(s.sicht, 'bank');
  const { de, en } = s.drin.TEXTE;
  assert.deepEqual([...de.bank], ['Ihre Zahlung ist noch nicht bestätigt', 'Haben Sie die Zahlung bei Ihrer Bank abgebrochen, können Sie neu beginnen. Ist die Zahlung doch schon freigegeben, erkennen wir das und schliessen Ihre Buchung ab.']);
  assert.deepEqual([...de.abgebrochen], ['Die Zahlung ist abgebrochen', 'Sie wurden nicht belastet. Falls Ihre Bank den Betrag reserviert hat, wird er wieder freigegeben. Sie können jetzt neu buchen.']);
  assert.equal(de.knopf.abbrechen, 'Abbrechen und neu beginnen');
  assert.equal(en.bank.length + en.abgebrochen.length, 4);
  assert.deepEqual(s.dialogDrin.alle((k) => k.className === 'amzd-knopf').map((k) => k.getAttribute('data-knopf')), ['abbrechen', 'pruefen']);
});

test('bank: die Abfragen laufen weiter, ohne neu zu zeichnen: Dialog und Fokus bleiben', async () => {
  const s = await amBankschalter(ablehnung);
  const [dialog, knopf, vorher] = [s.dialogDrin, s.knopfDrin('abbrechen'), fragen(s)];
  knopf.focus();
  await s.vor(MINUTE);
  assert.ok(fragen(s) > vorher + 2, String(fragen(s)));
  assert.ok(s.dialogDrin === dialog && s.doc.activeElement === knopf);
  await s.vor(60 * MINUTE);
  assert.ok(s.dialogDrin === dialog && fragen(s) <= 15, 'am Ende der Abfragen bleiben die Knoepfe stehen');
  await druecken(s, 'pruefen');
  assert.equal(s.sicht, 'bank');
});

test('bank: gibt der Gast nicht auf und die Zahlung geht durch, ist sie gebucht', async () => {
  const s = await amBankschalter(ablehnung, { stand: (b, nr) => (nr < 3 ? beiDerBank : gebucht) });
  await s.vor(MINUTE);
  assert.deepEqual([s.sicht, abbrueche(s).length, s.namen().filter((n) => n === 'payment_completed').length], ['gebucht', 0, 1]);
});

test('bank nur auf bank === true aus stand, nie aus details oder zahlen', async () => {
  for (const bank of ['true', 1, {}, null, undefined, false]) {
    const s = await amBankschalter(ablehnung, { stand: ok({ ergebnis: 'pruefung', bank }) });
    await s.vor(MINUTE);
    assert.equal(s.sicht, 'pruefung', String(bank));
  }
  const s = drin({ lager: lagerMit(), suche: RUECKKEHR, routen: { details: beiDerBank, stand: pruefung } });
  await ruhe();
  assert.deepEqual([s.sicht, s.wege('details').length], ['pruefung', 1]);
  const z = drin({ routen: { zahlen: beiDerBank, stand: pruefung } });
  await z.starten();
  await z.zahlen();
  await z.vor(MINUTE);
  assert.equal(z.sicht, 'pruefung');
});

test('Rueckkehr mit redirectResult: keine Ansicht bank, solange details aussteht oder nachgereicht wird', async () => {
  const s = drin({ lager: lagerMit(), suche: RUECKKEHR, routen: { ...weg(ablehnung), details: (b, nr) => (nr < 4 ? 'bricht' : 'offen') } });
  for (let t = 0; t < 70; t += 1) {
    assert.deepEqual([s.sicht, s.wege('stand').length], ['pruefung', 0], `Sekunde ${t}`);
    await s.vor(1000);
  }
  await s.vor(20000);  // erst wenn das Ergebnis der Bank endgueltig verloren ist
  assert.deepEqual([s.sicht, s.wege('details').length], ['bank', 4]);
});

test('ohne die Sitzung des Vorgangs im Speicher gibt es keinen Knopf, der nie wirken kann', async () => {
  for (const lager of [undefined, lagerMit({ vorgang: VORGANG_2 })]) {
    const s = drin({ lager, suche: `?zahlung=${VORGANG}`, routen: weg(ablehnung) });
    await s.vor(MINUTE);
    assert.deepEqual([s.sicht, s.knopfDrin('abbrechen')], ['pruefung', undefined]);
  }
});

test('zwei schnelle Klicks: eine Anfrage, mit der Sitzung aus dem Speicher; Knoepfe gesperrt, Abfragen ruhen', async () => {
  const s = await amBankschalter('offen');
  const k = s.knopfDrin('abbrechen');
  k.click(); k.click();
  await ruhe();
  const vorher = fragen(s);
  assert.deepEqual(abbrueche(s).map((p) => p.body), [{ vorgang: VORGANG, sitzung: SITZUNG, abbrechen: true }]);
  assert.deepEqual([k.disabled, s.knopfDrin('pruefen').disabled], [true, true]);
  await s.vor(50000);
  assert.deepEqual([fragen(s), abbrueche(s).length, s.sicht], [vorher, 1, 'bank']);
});

test('eine Abfrage, die beim Klick noch unterwegs ist, zaehlt nicht mehr', async () => {
  const s = await amBankschalter('offen', { stand: (b, nr) => (nr === 1 ? beiDerBank : 'offen') });
  await s.vor(2500);
  assert.equal(fragen(s), 2);
  await druecken(s);
  await s.vor(59000);
  assert.deepEqual([s.sicht, s.knopfDrin('abbrechen').disabled], ['bank', true]);

  // Trifft sie waehrend des Abbruchs ein, stoesst sie auch keine weitere an.
  let los;
  const t = await amBankschalter('offen');
  const echt = t.fenster.fetch;
  t.fenster.fetch = (url, init) => echt(url, init).then((r) => new Promise((gut) => { los = () => gut(r); }));
  await t.vor(2500);
  t.fenster.fetch = echt;
  await druecken(t);
  const vorher = fragen(t);
  los();
  await t.vor(50000);
  assert.deepEqual([fragen(t), abbrueche(t).length, t.knopfDrin('abbrechen').disabled], [vorher, 1, true]);
});

test('abgelehnt auf den Abbruch: sofort abgebrochen, Vorgang weg, Sitzung bleibt und traegt den neuen start', async () => {
  const s = await amBankschalter(ablehnung);
  await druecken(s);
  assert.deepEqual([s.sicht, s.stand.vorgang, s.stand.sitzung], ['abgebrochen', '', SITZUNG]);
  assert.deepEqual(s.dialogDrin.alle((k) => k.className === 'amzd-knopf').map((k) => k.getAttribute('data-knopf')), ['zu']);
  s.knopfDrin('zu').click();
  await s.vor(MINUTE);
  assert.deepEqual([s.dialogDrin, s.wege('stand').length, s.wege('start').length], [null, 2, 0]);
  await s.starten();
  assert.deepEqual([s.sicht, s.wege('start').map((p) => p.body.sitzung)], ['zahlen', [SITZUNG]]);
  await s.zahlen();
  assert.deepEqual([s.sicht, s.wege('zahlen').map((p) => [p.body.vorgang, p.body.sitzung])], ['gebucht', [[VORGANG_2, SITZUNG]]]);
});

test('hat der Gast gerade "Weiter zur Zahlung" gedrueckt, beginnt die neue Zahlung gleich, mit vollem Koerper', async () => {
  const s = await amBankschalter(ablehnung);
  s.knopfDrin('zu').click();
  await s.starten();
  assert.deepEqual([s.sicht, s.wege('start').length], ['bank', 0]);
  await druecken(s);
  await s.vor(1);
  const [start] = s.wege('start').map((p) => p.body);
  assert.deepEqual([s.sicht, start.sitzung, start.booker], ['zahlen', SITZUNG, BODY().booker]);
  await s.zahlen();
  assert.deepEqual([s.sicht, s.rueckfaelle.length], ['gebucht', 0]);
});

test('nach dem Abbruch fuehrt nichts auf den Zahlungslink: weder Ausfall noch Knopf, auch nicht beim naechsten Klick', async () => {
  for (const gleich of [true, false]) for (const start of [NEU, 'bricht', 'offen', { status: 409, daten: { grund: 'aus' } }]) {
    const s = await amBankschalter(ablehnung, { opts: { routen: { ...weg(ablehnung), start } } });
    if (gleich) { s.knopfDrin('zu').click(); await s.starten(); }
    await druecken(s);
    if (!gleich) { s.knopfDrin('zu').click(); await s.starten(); }
    assert.equal(s.knopfDrin('andere'), undefined);
    await s.vor(9000);
    assert.deepEqual([s.sicht, s.rueckfaelle.length], [start === NEU ? 'zahlen' : 'fehler', 0], JSON.stringify([gleich, start]));
  }
});

test('Zurueck-Taste, Seite aus dem Zwischenspeicher: abgebrochen statt neuem Vorgang, kein rueckfall', async () => {
  const s = drin({ routen: { ...weg(ablehnung), start: ok(START_GUT), zahlen: aktion } });
  await s.starten();
  await s.zahlen();
  await s.zurueckAusSpeicher();
  assert.equal(s.sicht, 'bank');
  await druecken(s);
  assert.deepEqual([s.sicht, s.wege('start').length, s.rueckfaelle.length, s.stand.vorgang], ['abgebrochen', 1, 0, '']);
  await s.zurueckAusSpeicher();
  assert.deepEqual([s.sicht, s.wege('stand').length], ['abgebrochen', 2]);
});

test('war die Zahlung doch durch: gebucht mit Nummer, gemeldet genau einmal; Klaerung bleibt Klaerung', async () => {
  const s = await amBankschalter(gebucht);
  await druecken(s);
  assert.equal(s.sicht, 'gebucht');
  assert.ok(s.dialogDrin.textContent.includes(NUMMER));
  assert.deepEqual(s.namen(), ['zahlung_drin_ok', 'booking_confirmed', 'payment_completed']);
  const k = await amBankschalter(ok({ ergebnis: 'klaerung' }));
  await druecken(k);
  assert.deepEqual([k.sicht, k.stand.vorgang, k.wege('start').length], ['klaerung', VORGANG, 0]);
});

test('pruefung ohne bank auf den Abbruch: wieder die gewoehnliche Pruefung bis zur Buchung', async () => {
  const s = await amBankschalter(pruefung, { stand: (b, nr) => (nr === 1 ? beiDerBank : nr < 4 ? pruefung : gebucht) });
  await druecken(s);
  assert.deepEqual([s.sicht, s.stand.vorgang], ['pruefung', VORGANG]);
  await s.vor(MINUTE);
  assert.equal(s.sicht, 'gebucht');
});

test('pruefung mit bank auf den Abbruch: Knopf bleibt, Abfragen laufen weiter, der zweite Versuch gelingt', async () => {
  const s = await amBankschalter((b, nr) => (nr === 1 ? beiDerBank : ablehnung));
  const dialog = s.dialogDrin;
  await druecken(s);
  const vorher = fragen(s);
  assert.ok(s.dialogDrin === dialog);
  assert.deepEqual([s.knopfDrin('abbrechen').disabled, s.knopfDrin('pruefen').disabled, s.stand.vorgang], [false, false, VORGANG]);
  await s.vor(30000);
  assert.ok(fragen(s) > vorher + 1);
  await druecken(s);
  assert.equal(s.sicht, 'abgebrochen');
});

test('Netzfehler, 429, 403, 5xx, Zeitablauf oder unbrauchbare Antwort beim Abbruch geben nichts frei', async () => {
  const faelle = ['bricht', 'offen', ...[400, 403, 404, 429, 500, 503].map((status) => ({ status, daten: { ergebnis: 'abgelehnt' } })), ok({}), ok({ ergebnis: 'gebucht' })];
  for (const antwort of faelle) {
    const name = JSON.stringify(antwort);
    const s = await amBankschalter(antwort);
    s.knopfDrin('zu').click();
    await s.starten();
    await s.vor(60 * MINUTE);  // auch nach dem Ende der Abfragen
    await druecken(s);
    const vorher = fragen(s);
    await s.vor(61000 + MINUTE);
    assert.deepEqual([s.stand.vorgang, s.wege('start').length, s.rueckfaelle.length], [VORGANG, 0, 0], name);
    assert.ok(['bank', 'pruefung'].includes(s.sicht), name);
    assert.ok(fragen(s) > vorher, name + ': es wird weiter gefragt');
    assert.equal(s.knopfDrin('abbrechen').disabled, false, name);
  }
});

test('schliesst der Gast waehrend des Abbruchs, bewirkt die spaete Antwort nichts', async () => {
  let los;
  const s = await amBankschalter(ablehnung);
  const echt = s.fenster.fetch;
  s.fenster.fetch = (url, init) => echt(url, init).then((r) => new Promise((gut) => { los = () => gut(r); }));
  await druecken(s);
  s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
  los();
  await ruhe(); await ruhe();
  assert.deepEqual([s.dialogDrin, s.stand.vorgang], [null, VORGANG]);
});

test('die Antwort auf den Abbruch geht verloren, der Server hat ihn aber: abgebrochen erst nach der Zweifelsfrist', async () => {
  let auf = false;
  const s = await amBankschalter(() => { auf = true; return 'bricht'; }, { stand: () => (auf ? ablehnung : beiDerBank) });
  await druecken(s);
  await s.vor(9000);
  assert.deepEqual([s.sicht, s.stand.vorgang], ['bank', VORGANG]);
  await s.vor(5000);
  assert.deepEqual([s.sicht, s.stand.vorgang, s.stand.sitzung], ['abgebrochen', '', SITZUNG]);

  auf = false;
  const t = await amBankschalter(() => { auf = true; return 'bricht'; }, { stand: () => (auf ? ablehnung : beiDerBank) });
  await druecken(t);
  await druecken(t, 'pruefen');  // fragt neu, weiss aber noch vom Abbruch
  await t.vor(15000);
  assert.equal(t.sicht, 'abgebrochen');
});

test('die Sperre des Zahlungslinks haelt nach dem Neuladen und nach einer spaeteren Ablehnung', async () => {
  const s = await amBankschalter(ablehnung);
  await druecken(s);
  s.knopfDrin('zu').click();
  const aus = { status: 409, daten: { grund: 'aus' } };
  const neu = drin({ lager: s.lager, routen: { start: (b, nr) => (nr === 1 ? NEU : aus), zahlen: ablehnung } });
  await neu.starten();
  await neu.zahlen();
  assert.equal(neu.sicht, 'abgelehnt');
  neu.knopfDrin('zu').click();
  await neu.starten();
  assert.deepEqual([neu.sicht, neu.rueckfaelle.length, neu.wege('start').map((p) => p.body.sitzung)], ['fehler', 0, [SITZUNG, SITZUNG]]);
});

test('die Sperre haelt auch, wenn der Gast dazwischen nur geoeffnet und nicht gezahlt hat', async () => {
  const s = await amBankschalter(ablehnung);
  await druecken(s);
  s.knopfDrin('zu').click();
  for (const start of [NEU, { status: 409, daten: { grund: 'aus' } }]) {
    const neu = drin({ lager: s.lager, routen: { start } });
    await neu.starten();
    assert.deepEqual([neu.sicht, neu.knopfDrin('andere'), neu.rueckfaelle.length], [start === NEU ? 'zahlen' : 'fehler', undefined, 0]);
    if (start === NEU) neu.knopfDrin('zu').click();
  }
});

test('eine gewoehnliche Ablehnung sperrt den Zahlungslink beim naechsten Klick nicht, wie bisher', async () => {
  const s = drin({ routen: { start: (b, nr) => (nr === 1 ? ok(START_GUT) : { status: 409, daten: { grund: 'aus' } }), zahlen: ablehnung } });
  await s.starten();
  await s.zahlen();
  s.knopfDrin('zu').click();
  await s.starten();
  assert.deepEqual([s.rueckfaelle, s.dialogDrin], [['aus'], null]);
});

test('zahlt inzwischen ein anderer Tab, fragt dieser nach dem Abbruch erst dessen Ausgang', async () => {
  const s = await amBankschalter(ablehnung);
  s.knopfDrin('zu').click();
  await s.starten();
  s.lager.m.set('amZahlungDrin.v1', JSON.stringify({ ...s.stand, vorgang: VORGANG_2 }));
  await druecken(s);
  assert.deepEqual([s.wege('start').length, s.stand.vorgang, s.wege('stand').at(-1).body], [0, VORGANG_2, { vorgang: VORGANG_2 }]);
});

test('Tastatur: waehrend des Abbruchs liegt der Fokus im Dialog, nach dem Fehlschlag wieder auf dem Knopf', async () => {
  const s = await amBankschalter('offen');
  s.knopfDrin('abbrechen').focus();
  await druecken(s);
  assert.equal(s.doc.activeElement, s.dialogDrin.children[1]);
  await s.vor(60500);
  assert.equal(s.doc.activeElement, s.knopfDrin('abbrechen'));
});
