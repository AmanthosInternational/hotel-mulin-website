// Kontrakt K4 des Bauplans mulin-gaestecode (Segment 0): die Fixture tests/fixtures/gast-api.json ist die
// gemeinsame Wahrheit von Seite und Backend (Routen, Felder, Statuscodes, Codeform). Ihr sha256 steht als
// dieselbe Zahl im Kontrakt des Backends; aendert sich eine Seite allein, wird der Kontrakttest dieser Seite rot.
// Die Fixture nennt die Form eines Codes, nie einen Code; Codes entstehen hier zur Laufzeit aus dem Alphabet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const ROH = readFileSync(join(here, 'fixtures', 'gast-api.json'), 'utf8');
const API = JSON.parse(ROH);
const PIN = '177d0eda53b4b729613f7327c9082be4a651d4edb44caaf916e5922368b4f618';
const ANMELDEN = '/api/gast/anmelden';
const BESTAETIGEN = '/api/gast/bestaetigen';
const WIDERSPRUCH = '/api/gast/widerspruch';

function normalisiert(eingabe) {
  let wert = String(eingabe);
  if (API.codeform.eingabe.gross) wert = wert.toUpperCase();
  for (const zeichen of API.codeform.eingabe.entfernen) wert = wert.split(zeichen).join('');
  return wert;
}

test('Fixture: sha256 ist die im Backend-Kontrakt gepinnte Zahl', () => {
  assert.equal(createHash('sha256').update(ROH, 'utf8').digest('hex'), PIN);
});

test('Fixture ist kanonisch: zwei Leerzeichen Einzug, Zeilenende, nur ASCII', () => {
  assert.equal(JSON.stringify(API, null, 2) + '\n', ROH);
  assert.ok(/^[\x00-\x7f]*$/.test(ROH));
  assert.deepEqual([API.plan, API.version, API.methode, API.inhalt], ['mulin-gaestecode', 1, 'POST', 'application/json']);
});

test('Codeform nimmt genau 32 Zeichen ohne 0, 1, I und O', () => {
  const form = new RegExp(API.codeform.muster);
  const zeichen = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz_-. /+';
  const gut = [...zeichen].filter((z) => form.test(API.codeform.praefix + z.repeat(8)));
  assert.equal(gut.length, 32);
  assert.equal(gut.join(''), API.codeform.alphabet);
  for (const z of '01IO') assert.ok(!gut.includes(z), z);
  const code = API.codeform.praefix + API.codeform.alphabet.slice(0, 8);
  assert.equal(code.length, API.codeform.laenge);
  assert.ok(form.test(code));
  for (const falsch of [code.slice(0, -1), code + '2', code.toLowerCase(), 'MX' + code.slice(2), code + '\n', ' ' + code, '']) {
    assert.ok(!form.test(falsch), JSON.stringify(falsch));
  }
});

test('Eingabe zaehlt gross und ohne Leerzeichen und Bindestriche', () => {
  const form = new RegExp(API.codeform.muster);
  const code = API.codeform.praefix + API.codeform.alphabet.slice(8, 16);
  assert.deepEqual(API.codeform.eingabe, { gross: true, entfernen: [' ', '-'] });
  assert.equal(normalisiert(' ' + code.slice(0, 5).toLowerCase() + ' - ' + code.slice(5).toLowerCase() + ' '), code);
  assert.ok(form.test(normalisiert(code.toLowerCase())));
  assert.ok(!form.test(normalisiert(code.slice(0, -1) + 'O')));
});

test('drei Routen, nur POST, mit Feldern und Statuscodes aus K4', () => {
  assert.equal(API.methode, 'POST');
  assert.deepEqual(Object.keys(API.routen), [ANMELDEN, BESTAETIGEN, WIDERSPRUCH]);
  const a = API.routen[ANMELDEN];
  assert.deepEqual(Object.keys(a.felder), ['email', 'quelle', 'sprache']);
  assert.deepEqual(Object.keys(a.antworten), ['202']);
  const b = API.routen[BESTAETIGEN];
  assert.deepEqual([Object.keys(b.felder), b.einer_von], [['token', 'kennung'], ['token', 'kennung']]);
  assert.deepEqual(Object.keys(b.antworten), ['200', '404', '410']);
  assert.deepEqual(b.antworten['200'], { status: ['code', 'schon', 'eingeloest'], code: 'codeform', gueltigBis: 'datum' });
  const w = API.routen[WIDERSPRUCH];
  assert.deepEqual([Object.keys(w.felder), w.einer_von, w.felder.loeschen], [['kennung', 'email', 'loeschen'], ['kennung', 'email'], 'wahrheitswert']);
  assert.deepEqual(Object.keys(w.antworten), ['200']);
  assert.equal(API.aus_status, 404);
  assert.deepEqual(API.quellen, ['altgast', 'eigengast', 'website', 'checkin', 'buchung']);
  assert.deepEqual(API.sprachen, ['de', 'en']);
  assert.ok(new RegExp(API.kennung_muster).test('0f8fad5b-d9cb-469f-a165-70867728950e'));
  assert.ok(!new RegExp(API.kennung_muster).test('0f8fad5b-d9cb-469f-a165-70867728950e?x=1'));
  assert.ok(new RegExp(API.datum_muster).test('2027-12-31'));
});

test('Buchungsstrecke: gastcode in Suche und Antwort, gastcode und newsletter in der Buchung', () => {
  const { angebote, buchung } = API.buchungsstrecke;
  assert.deepEqual([angebote.methode, angebote.pfad, Object.keys(angebote.parameter)], ['GET', '/api/offers', ['gastcode']]);
  assert.deepEqual(angebote.antwort, { gastcode: ['ok', 'unbekannt', 'vergeben', 'abgelaufen'] });
  assert.deepEqual(angebote.angebot, { gast: true });
  assert.deepEqual([buchung.methode, buchung.pfad, buchung.felder], ['POST', '/api/bookings', { gastcode: 'text', newsletter: 'wahrheitswert' }]);
});

test('jeder Zustand der Seite steht fuer eine Antwort der Routen', () => {
  const namen = ['angenommen', 'code', 'schon', 'eingeloest', 'unbekannt', 'abgelaufen', 'widerspruch', 'dienst_aus', 'netzfehler'];
  assert.deepEqual(Object.keys(API.zustaende), namen);
  for (const [name, z] of Object.entries(API.zustaende)) {
    assert.deepEqual(Object.keys(z), ['routen', 'status', 'antwort'], name);
    for (const route of z.routen) {
      assert.ok(route in API.routen, name);
      if (z.status !== null && z.status !== API.aus_status) assert.ok(String(z.status) in API.routen[route].antworten, name);
    }
  }
  const mitAntwort = Object.values(API.zustaende).filter((z) => z.antwort).map((z) => z.antwort);
  assert.deepEqual(mitAntwort, API.routen[BESTAETIGEN].antworten['200'].status);
  assert.deepEqual([API.zustaende.dienst_aus.status, API.zustaende.netzfehler.status], [404, null]);
});

test('Fixture nennt die Form, nie einen Code, und keine Adresse ausser der Form', () => {
  const ohneMuster = ROH.split(API.codeform.muster).join('');
  assert.ok(!new RegExp(API.codeform.muster.slice(1, -1)).test(ohneMuster));
  assert.ok(!/@/.test(ROH));
});
