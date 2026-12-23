// Testumgebung fuer js/zahlung-drin.js auf Grundlage von zahlung-stub.mjs: dazu ein Kopf, der
// Skript und Stil "laedt", die vier Routen und das Double des Drop-ins. Nur Hilfen, kein Testlauf.
import { webcrypto } from 'node:crypto';
import { seite, ruhe, speicher, quelle, Knoten, START, API, MINUTE } from './zahlung-stub.mjs';

export { ruhe, speicher, quelle, START, API, MINUTE };
export const MODUL = 'js/zahlung-drin.js';
export const DOUBLE = 'tests/zahlung-drin-adyen-double.js';
export const SPEICHER = 'amZahlungDrin.v1';
export const FELDER = ['betrag', 'gemeldet', 'haus', 'sitzung', 'v', 'vorgang', 'waehrung', 'zeit'];
export const VORGANG = '11111111-1111-4111-8111-111111111111';
export const VORGANG_2 = '22222222-2222-4222-8222-222222222222';
export const SITZUNG = '33333333-3333-4333-8333-333333333333';
export const KONTAKT = { postfach: 'hotel@example.com', telefon: '000 00 00' };
export const NUMMER = 'TEST-0001';
export const BETRAG = 47280;
export const GAST = { firstName: 'Testvorname', lastName: 'Testnachname', email: 'gast@example.com', phone: '0000000' };
export const START_GUT = { vorgang: VORGANG, betrag: BETRAG, waehrung: 'CHF', methoden: { paymentMethods: [{ type: 'scheme', name: 'Karte' }] }, clientKey: 'test_HARNESS', umgebung: 'test' };
export const BODY = () => ({ propertyId: 'MUBRIG', ratePlanId: 'P', arrival: '2027-02-14', departure: '2027-02-17', adults: 2, children: 0,
  totalAmount: 460.8, cityTax: 12, currency: 'CHF', booker: { ...GAST }, comment: '', upsells: [{ id: 'beer', name: 'Bier', price: 6.9 }, 'dog'] });
export const ok = (daten) => ({ status: 200, daten });
export const gebucht = ok({ ergebnis: 'gebucht', buchung: NUMMER });
export const aktion = ok({ ergebnis: 'aktion', action: { type: 'redirect', method: 'GET', url: 'https://bank.example.test/3ds' } });

export const gemerkterStand = (mehr = {}) => ({ v: 1, vorgang: VORGANG, sitzung: SITZUNG, haus: 'MUBRIG', betrag: BETRAG, waehrung: 'CHF', zeit: START, gemeldet: false, ...mehr });
export function lagerMit(mehr) {
  const l = speicher();
  l.m.set(SPEICHER, JSON.stringify(gemerkterStand(mehr)));
  return l;
}

/*
 * routen: { start, zahlen, details, stand } je Wert oder Funktion (body, nr) -> Antwort, 'bricht'
 * oder 'offen'. sdk: ok | bricht | stumm | stil (Stil faellt aus) | felder (Kartenfelder bleiben aus).
 */
export function drin({ routen = {}, sdk = 'ok', einrichten = true, kontakt = KONTAKT, hakenWirft = false, ...opts } = {}) {
  const alle = { start: ok(START_GUT), zahlen: gebucht, details: gebucht, stand: gebucht, ...routen };
  const zaehler = {};
  const s = seite({ ...opts, antwort: (pfad, body) => {
    const name = pfad.replace('/api/zahlung/', '');
    zaehler[name] = (zaehler[name] || 0) + 1;
    const a = alle[name];
    return typeof a === 'function' ? a(body, zaehler[name]) : a;
  } });
  s.fenster.crypto = webcrypto;
  s.location.reload = () => { s.neuGeladen = (s.neuGeladen || 0) + 1; };
  s.sdk = sdk;
  s.kopf = [];
  s.doc.head = new Knoten('head', s.doc);
  s.doc.head.appendChild = (el) => {
    Knoten.prototype.appendChild.call(s.doc.head, el);
    s.kopf.push(el);
    const stil = el.tagName === 'LINK';
    setImmediate(() => {
      if (s.sdk === 'stumm') return;
      if (s.sdk === 'bricht' || (s.sdk === 'stil' && stil)) { if (el.onerror) el.onerror(); return; }
      if (!stil) { s.laden(DOUBLE); s.fenster.__adyenDoubleStumm = s.sdk === 'felder'; }
      if (el.onload) el.onload();
    });
    return el;
  };
  s.ereignisse = [];
  s.rueckfaelle = [];
  const ereignis = (name, daten) => {
    s.ereignisse.push({ name, daten: { ...daten }, gemerkt: s.stand });
    if (hakenWirft) throw new Error('Messung kaputt');
  };
  s.laden(MODUL);
  s.drin = s.fenster.amZahlungDrin;
  Object.defineProperty(s, 'stand', { get: () => { const z = s.lager.m.get(SPEICHER); return z ? JSON.parse(z) : null; } });
  Object.defineProperty(s, 'dialogDrin', { get: () => s.doc.body.alle((k) => k.className === 'amzd-grund')[0] || null });
  Object.defineProperty(s, 'sicht', { get: () => (s.dialogDrin ? s.dialogDrin.getAttribute('data-ansicht') : null) });
  s.wege = (name) => s.spur.posts.filter((p) => p.url === `${API}/api/zahlung/${name}`);
  s.namen = () => s.ereignisse.map((e) => e.name);
  s.knopfDrin = (name) => s.dialogDrin && s.dialogDrin.alle((k) => k.tagName === 'BUTTON' && k.getAttribute('data-knopf') === name)[0];
  s.zahlknopf = () => s.dialogDrin && s.dialogDrin.alle((k) => k.className === 'double-zahlen')[0];
  s.starten = async (mehr = {}) => {
    s.drin.starten({ behaelter: s.doc.body, body: BODY(), anzeige: BETRAG, sprache: 'de', seite: 'start', ereignis, rueckfall: (g) => s.rueckfaelle.push(g), ...mehr });
    await ruhe(); await ruhe();
    await s.vor(1);  // das Double meldet sich mit setTimeout bereit
  };
  s.zahlen = async () => { s.zahlknopf().click(); await ruhe(); };
  if (einrichten) s.drin.einrichten({ api: API, ereignis, kontakt });
  return s;
}
