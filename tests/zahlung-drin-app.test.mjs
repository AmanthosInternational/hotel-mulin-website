// Zahlung mit einer App (Twint): der Server nennt in der Antwort die Zahlart, sobald es keine Karte
// ist. Dann reden die Ansichten von der App, nicht von Karte und Bank. Ohne zahlart bleibt alles, wie es war.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ok, lagerMit, ruhe, START_GUT, VORGANG, NUMMER } from './zahlung-drin-stub.mjs';

const APP = { zahlart: 'twint' };
const WAHL = { start: ok({ ...START_GUT, methoden: { paymentMethods: [{ type: 'scheme', name: 'Karte' }, { type: 'twint', name: 'TWINT' }] } }) };
const text = (s) => s.dialogDrin.textContent;
const zurueck = (antwort, mehr = {}) => drin({ lager: lagerMit({}), suche: `?zahlung=${VORGANG}&redirectResult=abc`, routen: { details: ok(antwort), stand: ok(antwort), ...mehr } });

test('abgelehnt: mit der App keine andere Karte, mit Karte wie bisher', async () => {
  for (const [mehr, da, weg] of [[APP, 'Andere Zahlart wählen', /Karte|Bank/], [{}, 'Andere Karte verwenden', /App/]]) {
    const s = drin({ routen: { ...WAHL, zahlen: ok({ ergebnis: 'abgelehnt', ...mehr }) } });
    await s.starten();
    await s.zahlen();
    assert.equal(s.sicht, 'abgelehnt');
    assert.equal(s.knopfDrin('nochmals').textContent, da);
    assert.doesNotMatch(text(s), weg);
    s.knopfDrin('nochmals').click();
    await ruhe(); await ruhe();
    assert.equal(s.sicht, 'zahlen');
  }
});

test('noch nicht bestaetigt: die Ansicht spricht von der App, der Abbruch auch', async () => {
  for (const [mehr, da, weg] of [[APP, /in der App/, /Bank/], [{}, /bei Ihrer Bank/, /App/]]) {
    const s = zurueck({ ergebnis: 'pruefung', bank: true, ...mehr }, { stand: (b) => ok(b.abbrechen ? { ergebnis: 'abgelehnt', ...mehr } : { ergebnis: 'pruefung', bank: true, ...mehr }) });
    await ruhe(); await ruhe();
    await s.vor(2000); await ruhe();
    assert.equal(s.sicht, 'bank');
    assert.match(text(s), da);
    assert.doesNotMatch(text(s), weg);
    s.knopfDrin('abbrechen').click();
    await ruhe(); await ruhe();
    assert.equal(s.sicht, 'abgebrochen');
    assert.equal(/in der App doch noch/.test(text(s)), !!mehr.zahlart);
    assert.doesNotMatch(text(s), weg);
  }
});

test('nicht mehr verfuegbar: der Betrag geht zurueck, ohne Zusage, dass nichts belastet wurde', async () => {
  const s = zurueck({ ergebnis: 'nicht_verfuegbar', ...APP });
  await ruhe(); await ruhe();
  assert.equal(s.sicht, 'nicht_verfuegbar');
  assert.match(text(s), /geht an Sie zurück/);
  assert.doesNotMatch(text(s), /nicht belastet|reserviert/);
});

test('Rueckkehr in einem anderen Browser: ohne Speicher steht die Buchung trotzdem da', async () => {
  const s = drin({ suche: `?zahlung=${VORGANG}&redirectResult=abc`, routen: { details: ok({ ergebnis: 'gebucht', buchung: NUMMER, ...APP }) } });
  await ruhe(); await ruhe();
  assert.equal(s.sicht, 'gebucht');
  assert.ok(text(s).includes(NUMMER));
});

test('nach der App mit Karte bezahlt: die Texte wechseln mit', async () => {
  const s = drin({ routen: { ...WAHL, zahlen: (b, nr) => ok({ ergebnis: 'abgelehnt', ...(nr === 1 ? APP : {}) }) } });
  await s.starten();
  await s.zahlen();
  s.knopfDrin('nochmals').click();
  await ruhe(); await ruhe(); await s.vor(1);
  await s.zahlen();
  assert.equal(s.knopfDrin('nochmals').textContent, 'Andere Karte verwenden');
});
