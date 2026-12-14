// Die Frist heisst ueberall 90 Minuten: so lange wartet der Server, bevor er storniert.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { quelle, WURZEL } from './zahlung-stub.mjs';

const ZEHN = /(?<!\d)10\s*(?:Minuten|Min\.|minutes|minuti|min\b|分|분)/i;
const SPRACHEN = readdirSync(join(WURZEL, 'locales')).filter((f) => /^[a-z]{2}\.json$/.test(f));
const buchung = (datei) => JSON.parse(quelle('locales/' + datei)).booking;

test('kein Text der Buchung nennt 10 Minuten', () => {
  assert.ok(SPRACHEN.length >= 2);
  for (const datei of SPRACHEN) {
    for (const [k, v] of Object.entries(buchung(datei))) assert.ok(!ZEHN.test(String(v)), `${datei} booking.${k}`);
  }
  for (const datei of ['js/booking.js', 'js/zahlung.js']) assert.ok(!ZEHN.test(quelle(datei)), datei);
});

test('die Stornofrist nennt in jeder Sprache 90', () => {
  for (const datei of SPRACHEN) assert.match(buchung(datei).will_be_cancelled, /(?<!\d)90(?!\d)/, datei);
});

test('kein Satz verspricht mehr ein Zahlungsfenster', () => {
  for (const datei of SPRACHEN) {
    assert.doesNotMatch(buchung(datei).payment_secure_note, /fenster|window|fenêtre|finestra|ウィンドウ|窗口|창/i, datei);
  }
});
