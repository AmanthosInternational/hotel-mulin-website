// Kontrakt von js/zahlung.js: Form, Konstanten, Zustand, Quelltext-Wache.
import test from 'node:test';
import assert from 'node:assert/strict';
import { quelle, seite, eingerichtet, speicher, DATEN, LINK, START } from './zahlung-stub.mjs';

const QUELLE = quelle('js/zahlung.js');
const SCHLUESSEL = ['betrag', 'buchung', 'gemeldet', 'haus', 'link', 'res', 'sprache', 'v', 'waehrung', 'zeit'];
const DIENSTE = ['eu.adyen.link', 'checkout.adyen.com', 'checkoutshopper-live.adyen.com'];
const FALSCH = [
  'http://eu.adyen.link/PLTESTMOCK', 'https://eu.adyen.link.example.com/PLTESTMOCK', 'https://user@eu.adyen.link/PLTESTMOCK',
  'https://user:pw@eu.adyen.link/PLTESTMOCK', 'https://eu.adyen.link@example.com/x', 'https://eu.adyen.link:8443/PLTESTMOCK',
  'javascript:alert(1)', 'data:text/html,x', '//eu.adyen.link/x', '/x', '', null, undefined, 42, {}, [LINK],
];

test('Form und Konstanten', () => {
  const m = seite().laden('js/zahlung.js').modul;
  for (const f of ['ziel', 'einrichten', 'starten', 'merken']) assert.equal(typeof m[f], 'function', f);
  assert.deepEqual([m.FRIST_MIN, m.ZAHLBAR_MIN, m.ABFRAGE_MS, m.RUECKKEHR_VERSUCHE, m.HALTBAR_H], [90, 85, 10000, 12, 24]);
  assert.equal(m.SCHLUESSEL, 'amZahlung.v1');
  assert.deepEqual([...m.FELDER].sort(), SCHLUESSEL);
});

test('ziel laesst nur die drei Zahlungshosts ueber https zu', () => {
  const { ziel } = seite().laden('js/zahlung.js').modul;
  for (const h of DIENSTE) assert.equal(ziel(`https://${h}/a?b=1`), `https://${h}/a?b=1`);
  for (const f of FALSCH) assert.equal(ziel(f), null, String(f));
});

test('starten mit falschem Link: false, nichts gemerkt, keine Navigation, kein Dialog', () => {
  const s = eingerichtet();
  for (const link of FALSCH) assert.equal(s.modul.starten({ ...DATEN, link }), false, String(link));
  assert.equal(s.modul.starten(null), false);
  assert.deepEqual([s.lager.m.size, s.spur.ziele.length, s.dialog], [0, 0, null]);
});

test('ein im Speicher verfaelschter Zustand wird geloescht und nie angesteuert', () => {
  const gut = { v: 1, ...DATEN, sprache: 'de', zeit: START, gemeldet: false };
  const faelle = [
    { ...gut, link: 'https://eu.adyen.link.example.com/x' }, { ...gut, v: 2 }, { ...gut, res: '<b>' }, { ...gut, buchung: 7 },
    { ...gut, betrag: '472.8' }, { ...gut, zeit: START + 9e6 }, { ...gut, sprache: 'de-CH' }, { ...gut, gemeldet: 'ja' },
    { ...gut, mehr: 1 }, [], 'text', null,
  ];
  for (const z of faelle) {
    const lager = speicher();
    lager.m.set('amZahlung.v1', JSON.stringify(z));
    const s = eingerichtet({ lager });
    assert.deepEqual([s.spur.posts.length, s.dialog, lager.m.size], [0, null, 0], JSON.stringify(z));
  }
  const lager = speicher();
  lager.m.set('amZahlung.v1', '{kaputt');
  assert.equal(eingerichtet({ lager }).dialog, null);
});

test('keine Gastdaten im Speicher, weder bei starten noch bei merken', () => {
  const gast = { email: 'gast@example.com', firstName: 'Vorname', lastName: 'Nachname', phone: '0000000', arrival: '2027-02-14' };
  for (const weg of ['starten', 'merken']) {
    const s = eingerichtet();
    assert.equal(s.modul[weg]({ ...DATEN, ...gast }), true);
    assert.deepEqual([...s.lager.m.keys()], ['amZahlung.v1']);
    assert.deepEqual(Object.keys(s.gemerkt).sort(), SCHLUESSEL);
    const roh = s.lager.m.get('amZahlung.v1');
    for (const wert of Object.values(gast)) assert.ok(!roh.includes(wert), wert);
    assert.deepEqual([s.spur.sitzung.m.size, s.doc.cookie], [0, '']);
  }
});

test('gesperrter Speicher: die Zahlung startet trotzdem', () => {
  const s = eingerichtet({ lager: speicher(true) });
  assert.equal(s.modul.starten(DATEN), true);
  assert.deepEqual(s.spur.ziele, [LINK]);
});

test('Quelltext: ES5, kein HTML aus Zeichenketten, kein neues Fenster, Kern markiert', () => {
  const code = QUELLE.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  for (const muster of [/innerHTML/, /insertAdjacentHTML/, /document\.write/, /window\.open/, /=>/, /\blet\s/, /\bconst\s/, /`/, /sessionStorage/, /document\.cookie/]) {
    assert.ok(!muster.test(code), String(muster));
  }
  assert.ok(QUELLE.slice(QUELLE.indexOf('// >>> kern')).split('\n').length <= 400);
  for (const marke of ['// >>> konfiguration', '// >>> kern']) assert.equal(QUELLE.split('\n').filter((z) => z === marke).length, 1, marke);
  assert.ok(!QUELLE.includes('—') && !QUELLE.includes('ß'));
});

test('jede Sprache traegt jeden Text, nur die zwei bekannten Platzhalter', () => {
  const { texte, kontakt } = seite().laden('js/zahlung.js').modul.KONFIG;
  assert.match(kontakt, /^[a-z]+@amanthos(living)?\.com$/);
  const soll = Object.keys(texte.en).sort();
  for (const [sprache, t] of Object.entries(texte)) {
    assert.deepEqual(Object.keys(t).sort(), soll, sprache);
    for (const [k, v] of Object.entries(t)) {
      assert.ok(v.trim().length > 0, `${sprache}.${k}`);
      assert.deepEqual(v.match(/\{[^}]*\}/g) || [], k === 'text_offen' ? v.match(/\{(?:zeit|frist)\}/g) : [], `${sprache}.${k}`);
    }
    assert.ok(t.text_offen.includes('{zeit}') && t.text_offen.includes('{frist}'), sprache);
  }
});
