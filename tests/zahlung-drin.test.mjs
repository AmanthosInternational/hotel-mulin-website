// js/zahlung-drin.js: Aufrufform und Ansichten in de und en, Fokus und Tasten, Drop-in, was an
// die vier Routen geht, Rueckkehr von der Bank, Abstaende. Schutzregeln: zahlung-drin-schutz.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, ruhe, quelle, lagerMit, ok, gebucht, aktion, BODY, GAST, START_GUT, KONTAKT, MODUL, VORGANG, SITZUNG, NUMMER, BETRAG, MINUTE } from './zahlung-drin-stub.mjs';

const SUCHE = `?utm_source=x&zahlung=${VORGANG}&redirectResult=X6Xt%2BfGC3%21Y`;
const ergebnis = (e, mehr = {}) => ok({ ergebnis: e, ...mehr });
const pruefung = ergebnis('pruefung');
const code = quelle(MODUL);
const LAGEN = {
  zahlen: {}, pruefung: { zahlen: pruefung }, gebucht: {}, abgelehnt: { zahlen: ergebnis('abgelehnt') },
  nicht_verfuegbar: { zahlen: ergebnis('nicht_verfuegbar') }, klaerung: { zahlen: ergebnis('klaerung') },
  geaendert: { start: { status: 409, daten: { grund: 'betrag' } } }, fehler: { zahlen: { status: 400, daten: {} } },
  bank: { zahlen: 'bricht', stand: ergebnis('pruefung', { bank: true }) },
  abgebrochen: { zahlen: 'bricht', stand: (b) => (b.abbrechen ? ergebnis('abgelehnt') : ergebnis('pruefung', { bank: true })) },
};
async function inAnsicht(name, sprache = 'de') {
  const s = drin({ routen: LAGEN[name] });
  await s.starten({ sprache });
  if (!['zahlen', 'geaendert'].includes(name)) await s.zahlen();
  if (['bank', 'abgebrochen'].includes(name)) await s.vor(2500);
  if (name === 'abgebrochen') { s.knopfDrin('abbrechen').click(); await ruhe(); }
  return s;
}

// 500 statt 450 Zeilen seit der Nachbesserung vom 24.12.2026: der Abbruch einer Zahlung bei der Bank
// (zwei Ansichten, eine Anfrage) gehoert in dasselbe Modul, weil er dessen Vorgang und Sitzung aendert.
// 520 seit K-4533: sofort ein Text nach "Bezahlen" und der Weg zurueck zum ausgefuellten Formular; die
// Angaben selbst liegen in js/zahlung-angaben.js, nicht hier.
test('Modul: ES5, eine IIFE, hoechstens 520 Zeilen, kein innerHTML, nur der eine Speicherschluessel', () => {
  assert.ok(code.trimEnd().split('\n').length <= 520);
  assert.equal(/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\beval\b|console\.|=>|`\$|\b(let|const|await) |\bclass \w|\basync function/.exec(code), null);
  assert.equal(/sessionStorage|document\.cookie|\u2014|\u00df/.exec(code), null);
  assert.deepEqual([...new Set(code.match(/am[A-Z]\w+\.v\d/g))], ['amZahlungDrin.v1']);
});

test('Aufrufform nach K7; moeglich nur bei zahlung drin zuoberst in der Angebotsantwort', () => {
  const { drin: m } = drin();
  for (const f of ['moeglich', 'starten', 'einrichten']) assert.equal(typeof m[f], 'function');
  assert.equal(m.moeglich({ zahlung: 'drin', offers: [] }), true);
  for (const a of [null, undefined, {}, { zahlung: '' }, { zahlung: true }, { offers: [{ zahlung: 'drin' }] }]) assert.equal(m.moeglich(a), false);
});

test('ohne Aufruf passiert nichts: kein Dialog, kein Skript, keine Anfrage', async () => {
  const s = drin();
  await s.vor(MINUTE);
  assert.deepEqual([s.dialogDrin, s.kopf.length, s.spur.posts.length, s.lager.m.size], [null, 0, 0, 0]);
});

for (const name of Object.keys(LAGEN)) {
  test(`Ansicht ${name}: Titel und Text in de und en, benannter Dialog, Fokus darin`, async () => {
    const titel = [];
    for (const sprache of ['de', 'en']) {
      const s = await inAnsicht(name, sprache);
      const w = s.drin.TEXTE[sprache];
      const dialog = s.dialogDrin.children[1];
      const [h, p] = dialog.children;
      assert.equal(s.sicht, name);
      assert.deepEqual([h.textContent, h.id, p.id], [w[name][0], 'amzdTitel', 'amzdText']);
      assert.equal(p.textContent, w[name][1].replace('{betrag}', 'CHF 472.80'));
      assert.deepEqual(['role', 'aria-modal', 'aria-labelledby', 'aria-describedby'].map((a) => dialog.getAttribute(a)), ['dialog', 'true', 'amzdTitel', 'amzdText']);
      assert.equal(s.doc.activeElement, dialog);
      for (const k of dialog.alle((x) => x.getAttribute('data-knopf') && x.className === 'amzd-knopf')) assert.equal(k.textContent, w.knopf[k.getAttribute('data-knopf')]);
      assert.equal(s.knopfDrin('zu') && s.dialogDrin.alle((k) => k.className === 'amzd-knopf amzd-x')[0].getAttribute('aria-label'), w.knopf.zu);
      titel.push(h.textContent);
    }
    assert.notEqual(titel[0], titel[1]);
  });
}

test('de und en tragen dieselben Schluessel und gleich viele Texte, keiner ist leer', () => {
  const { TEXTE } = drin().drin;
  const form = (w) => Object.entries(w).map(([k, v]) => [k, typeof v === 'string' ? 1 : Object.keys(v).join()]);
  assert.deepEqual(form(TEXTE.de), form(TEXTE.en));
  assert.ok(Object.values(TEXTE).every((w) => Object.values(w).every((v) => (typeof v === 'string' ? v : Object.values(v).every(Boolean)))));
});

test('die festgelegten Saetze stehen woertlich', () => {
  const { de } = drin().drin.TEXTE;
  assert.ok(de.geaendert[1].startsWith('Preis oder Verfügbarkeit hat sich geändert, bitte neu suchen'));
  assert.equal(de.nicht_verfuegbar[1], 'Sie wurden nicht belastet, der reservierte Betrag wird freigegeben.');
  assert.equal(de.klaerung[1], 'Zahlung eingegangen, die Bestätigung folgt per E-Mail, bitte nicht erneut buchen.');
  assert.equal(de.pruefung[1], 'Das dauert bis zu einer Minute. Bitte lassen Sie die Seite offen und buchen Sie nicht erneut.');
});

test('gebucht zeigt die Buchungsnummer, sonst zeigt sie keine Ansicht', async () => {
  for (const name of Object.keys(LAGEN)) {
    const s = await inAnsicht(name);
    assert.equal(s.dialogDrin.textContent.includes(NUMMER), name === 'gebucht', name);
  }
});

test('Fokus: verlaesst er den Dialog, kommt er zurueck; nach dem Schliessen steht er am alten Ort', async () => {
  const s = drin();
  const knopf = s.doc.createElement('button');
  s.doc.body.appendChild(knopf);
  knopf.focus();
  await s.starten();
  const dialog = s.dialogDrin.children[1];
  knopf.focus();
  s.doc.hoerer.focusin.forEach((f) => f({ target: knopf }));
  assert.equal(s.doc.activeElement, dialog);
  s.zahlknopf().focus();
  s.doc.hoerer.focusin.forEach((f) => f({ target: s.zahlknopf() }));
  assert.equal(s.doc.activeElement, s.zahlknopf());
  s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
  assert.deepEqual([s.dialogDrin, s.doc.activeElement === knopf], [null, true]);
});

test('waehrend der Zahlung laesst sich nichts schliessen, danach schon', async () => {
  const s = drin({ routen: { zahlen: 'offen' } });
  await s.starten();
  await s.zahlen();
  assert.ok(s.knopfDrin('zu').disabled && s.knopfDrin('andere').disabled);
  s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
  assert.equal(s.sicht, 'zahlen');
  await s.vor(61000);
  assert.equal(s.sicht, 'pruefung');
  s.dialogDrin.ausloesen('keydown', { key: 'Escape' });
  assert.equal(s.dialogDrin, null);
});

test('zweiter Aufruf bei offenem Dialog bewirkt nichts', async () => {
  const s = drin();
  await s.starten();
  await s.starten();
  assert.deepEqual([s.wege('start').length, s.doc.body.children.length], [1, 1]);
});

test('ohne einrichten geht der Gast auf den alten Weg', async () => {
  const s = drin({ einrichten: false });
  await s.starten();
  assert.deepEqual([s.rueckfaelle, s.spur.posts.length], [['aufruf'], 0]);
});

test('start: Koerper wie /api/bookings, dazu sitzung, seite, anzeige; upsells nur als Kennungen', async () => {
  const s = drin();
  const body = BODY();
  await s.starten({ body, seite: 'sofort' });
  const { sitzung, ...rest } = s.wege('start')[0].body;
  assert.match(sitzung, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.deepEqual(rest, { ...BODY(), upsells: ['beer', 'dog'], seite: 'sofort', anzeige: BETRAG });
  assert.deepEqual(body, BODY(), 'der Koerper der Seite bleibt unveraendert');
});

test('zahlen: vorgang, sitzung und nur die vier erlaubten Felder', async () => {
  const s = drin();
  await s.starten();
  await s.zahlen();
  const b = s.wege('zahlen')[0].body;
  assert.deepEqual(Object.keys(b).sort(), ['daten', 'sitzung', 'vorgang']);
  assert.deepEqual([b.vorgang, b.sitzung], [VORGANG, s.wege('start')[0].body.sitzung]);
  assert.deepEqual(Object.keys(b.daten).sort(), ['browserInfo', 'origin', 'paymentMethod', 'riskData']);
});

test('weicht der Betrag des Servers von der Anzeige ab, zahlt niemand: neu suchen, kein Rueckfall', async () => {
  const s = drin({ routen: { start: ok({ ...START_GUT, betrag: BETRAG + 100 }) } });
  await s.starten();
  assert.deepEqual([s.sicht, s.rueckfaelle.length, s.kopf.length], ['geaendert', 0, 0]);
  s.knopfDrin('neu').click();
  assert.equal(s.neuGeladen, 1);
});

test('409 angebot: neu suchen, kein Rueckfall', async () => {
  const s = drin({ routen: { start: { status: 409, daten: { grund: 'angebot' } } } });
  await s.starten();
  await s.vor(MINUTE);
  assert.deepEqual([s.sicht, s.rueckfaelle.length], ['geaendert', 0]);
});

test('Drop-in: Version, Host je Umgebung, Pruefsummen und crossorigin, erst beim Zahlschritt', async () => {
  for (const umgebung of ['test', 'live']) {
    const s = drin({ routen: { start: ok({ ...START_GUT, umgebung }) } });
    assert.equal(s.kopf.length, 0);
    await s.starten();
    const [stil, skript] = s.kopf;
    const ort = `https://checkoutshopper-${umgebung}.cdn.adyen.com/checkoutshopper/sdk/6.51.0/adyen.`;
    assert.deepEqual([stil.rel, stil.href, stil.crossOrigin, stil.integrity], ['stylesheet', `${ort}css`, 'anonymous', 'sha384-bsZ6v+NHQAtbhmqDutuebMCLR9M0YOEcokgpr1aI2OSvX6guNuBSrqOhdDgesFXX']);
    assert.deepEqual([skript.src, skript.crossOrigin, skript.integrity], [`${ort}js`, 'anonymous', 'sha384-EFT0bF9tyBZv3DKWj/UtxTZxwtbVjcE2dd8DvLYf6Tl2nLKr0nvDClmTtE6YRlYh']);
  }
});

// Der Name der Karte kommt seit dem 24.12.2026 von der Seite, nicht mehr aus start.
test('Drop-in: Betrag, Sprache, Land und Zahlarten kommen aus start; zweites Mal ohne neues Laden', async () => {
  const s = drin({ routen: { zahlen: (b, nr) => (nr === 1 ? ergebnis('abgelehnt') : gebucht) } });
  const gesehen = [];
  await s.starten({ sprache: 'en' });
  const echt = s.fenster.AdyenWeb.AdyenCheckout;
  s.fenster.AdyenWeb.AdyenCheckout = (o) => { gesehen.push(o); return echt(o); };
  await s.zahlen();
  s.knopfDrin('nochmals').click();
  await ruhe(); await ruhe();
  assert.equal(s.kopf.length, 2);
  const { onSubmit, ...o } = gesehen[0];
  assert.equal(typeof onSubmit, 'function');
  assert.deepEqual(JSON.parse(JSON.stringify(o)), { clientKey: START_GUT.clientKey, environment: 'test', locale: 'en-US', countryCode: 'CH', amount: { value: BETRAG, currency: 'CHF' }, paymentMethodsResponse: { paymentMethods: [{ type: 'scheme', name: 'Card' }] }, analytics: { enabled: false } });
  await s.zahlen();
  assert.equal(s.sicht, 'gebucht');
});

// Das Konto nennt die Zahlart scheme "Cards", gleich in welcher Sprache der Gast bucht.
test('Name der Karte folgt der Sprache der Seite, andere Zahlarten behalten ihren', async () => {
  for (const [sprache, karte] of [['de', 'Karte'], ['en', 'Card']]) {
    const methoden = { paymentMethods: [{ type: 'scheme', name: 'Cards' }, { type: 'applepay', name: 'Apple Pay' }] };
    const s = drin({ routen: { start: ok({ ...START_GUT, methoden }), zahlen: ergebnis('abgelehnt') } });
    const echt = [];
    await s.starten({ sprache });
    const { AdyenCheckout } = s.fenster.AdyenWeb;
    s.fenster.AdyenWeb.AdyenCheckout = (o) => { echt.push(o.paymentMethodsResponse.paymentMethods.map((m) => m.name).join()); return AdyenCheckout(o); };
    await s.zahlen();
    s.knopfDrin('nochmals').click();
    await ruhe(); await ruhe();
    assert.deepEqual(echt, [karte + ',Apple Pay']);
  }
});

test('Knopf "Andere Zahlart, zum Beispiel Twint" nur, wenn Twint nicht schon zur Wahl steht', async () => {
  for (const [arten, da] of [[['scheme'], true], [['scheme', 'applepay'], true], [['scheme', 'twint'], false], [['twint', 'scheme'], false], [['twint'], false]]) {
    const paymentMethods = arten.map((type) => ({ type, name: type }));
    const s = drin({ routen: { start: 'offen' } });
    await s.starten();
    assert.equal(s.knopfDrin('andere'), undefined, 'vor der Antwort ist die Wahl unbekannt, der Knopf blitzt nicht auf');
    const t = drin({ routen: { start: ok({ ...START_GUT, methoden: { paymentMethods } }) } });
    await t.starten();
    assert.deepEqual([t.sicht, !!t.knopfDrin('andere')], ['zahlen', da], arten.join());
  }
});

test('hoechstens drei Zahlversuche, danach neu suchen statt andere Karte', async () => {
  const s = drin({ routen: { zahlen: ergebnis('abgelehnt') } });
  await s.starten();
  for (const nr of [1, 2, 3]) {
    await s.zahlen();
    assert.equal(s.sicht, 'abgelehnt');
    assert.deepEqual([!!s.knopfDrin('nochmals'), !!s.knopfDrin('neu')], [nr < 3, nr === 3]);
    if (nr < 3) { s.knopfDrin('nochmals').click(); await ruhe(); await ruhe(); }
  }
  assert.ok(s.dialogDrin.textContent.includes(s.drin.TEXTE.de.abgelehnt[2]));
});

test('Rueckkehr von der Bank: details mit redirectResult, danach saubere Adresse ohne Verlust der uebrigen', async () => {
  const s = drin({ lager: lagerMit(), suche: SUCHE, hash: '#zimmer' });
  await ruhe();
  assert.deepEqual(s.wege('details').map((p) => p.body), [{ vorgang: VORGANG, details: { redirectResult: 'X6Xt+fGC3!Y' } }]);
  assert.deepEqual([s.sicht, s.wege('stand').length], ['gebucht', 0]);
  assert.deepEqual([s.location.search, s.location.hash], ['?utm_source=x', '#zimmer']);
});

test('Rueckkehr abgelehnt: neue Suche, der Vorgang ist nach dem Schliessen vergessen, die Sitzung bleibt', async () => {
  const s = drin({ lager: lagerMit(), suche: SUCHE, routen: { details: ergebnis('abgelehnt') } });
  await ruhe();
  assert.deepEqual([s.sicht, !!s.knopfDrin('neu'), !!s.knopfDrin('nochmals')], ['abgelehnt', true, false]);
  s.knopfDrin('zu').click();
  assert.deepEqual([s.stand.vorgang, s.stand.sitzung], ['', SITZUNG]);
});

test('?zahlung= mit fremdem Wert (js/zahlung.js, dev-server) wird nicht angefasst', async () => {
  for (const suche of ['?zahlung=offen', '?zahlung=', `?zahlung=${VORGANG}x`, '?zahlung=%E0%A4%A']) {
    const s = drin({ suche });
    await s.vor(MINUTE);
    assert.deepEqual([s.dialogDrin, s.spur.posts.length, s.location.search], [null, 0, suche], suche);
  }
});

test('stand: wachsender Abstand mit Obergrenze, danach Kontakt und Knopf statt endloser Abfragen', async () => {
  const s = drin({ lager: lagerMit(), routen: { stand: pruefung } });
  await s.vor(60 * MINUTE);
  const t = s.wege('stand').map((p) => p.t);
  const abstand = t.slice(1).map((x, i) => x - t[i]);
  assert.ok(abstand.every((x, i) => i === 0 || x >= abstand[i - 1]) && Math.max(...abstand) <= 61000, String(abstand));
  assert.ok(t.at(-1) - t[0] > 3 * MINUTE && t.length <= 15, String(t.length));
  assert.ok(s.dialogDrin.textContent.includes(s.drin.TEXTE.de.pruefung[2]) && s.dialogDrin.textContent.includes(KONTAKT.postfach));
  s.knopfDrin('pruefen').click();
  await ruhe();
  assert.equal(s.wege('stand').length, t.length + 1);
});

test('Weiterleitung: Drop-in bekommt die Aktion; bleibt die Seite stehen, wird nachgefragt', async () => {
  const s = drin({ routen: { zahlen: aktion, stand: gebucht } });
  await s.starten();
  await s.zahlen();
  assert.deepEqual([s.spur.ziele, s.wege('stand').length], [['https://bank.example.test/3ds'], 0]);
  await s.vor(21000);
  assert.deepEqual([s.sicht, s.wege('stand').length], ['gebucht', 1]);
});

test('eine Aktion ohne brauchbare Weiterleitung verlaesst die Seite nicht und heisst Pruefung', async () => {
  for (const action of [undefined, { type: 'threeDS2' }, { type: 'redirect' }, { type: 'redirect', url: 'javascript:alert(1)' }]) {
    const s = drin({ routen: { zahlen: ergebnis('aktion', { action }), stand: pruefung } });
    await s.starten();
    await s.zahlen();
    assert.deepEqual([s.sicht, s.spur.ziele], ['pruefung', []], JSON.stringify(action));
  }
});

test('Ereignisse des Wegs in der Reihenfolge, ohne Angaben zur Person', async () => {
  const s = drin();
  await s.starten();
  await s.zahlen();
  assert.deepEqual(s.namen(), ['zahlung_drin_gezeigt', 'zahlung_drin_gesendet', 'zahlung_drin_ok', 'booking_confirmed', 'payment_completed']);
  const daten = JSON.stringify(s.ereignisse.map((e) => e.daten));
  for (const wert of Object.values(GAST)) assert.ok(!daten.includes(wert), wert);
});

test('dev-server: die Stellen, die er im Speicher umschreibt, stehen genau so im Modul', () => {
  const server = quelle('tests/dev-server.py');
  assert.ok(server.includes('"https://checkoutshopper-{umgebung}.cdn.adyen.com/"'));
  assert.equal(code.split("'https://checkoutshopper-{umgebung}.cdn.adyen.com/").length, 2);
  assert.equal(code.match(/adyen\.com/g).length, 1, 'kein zweiter Weg zu Adyen');
  for (const name of ['SRI_JS', 'SRI_CSS']) assert.match(code, new RegExp(`var ${name} = 'sha384-[^']+';`));
});

test('Kontakt kommt von der Seite; fehlt er, fuehrt die Ansicht zum Impressum, nie ins Leere', async () => {
  const ziele = async (kontakt) => {
    const s = drin({ kontakt, routen: { zahlen: ergebnis('klaerung') } });
    await s.starten();
    await s.zahlen();
    return s.dialogDrin.alle((k) => k.tagName === 'A').map((k) => k.href);
  };
  assert.deepEqual(await ziele(KONTAKT), ['mailto:hotel@example.com', 'tel:0000000']);
  assert.deepEqual(await ziele(null), ['./impressum.html']);
});
