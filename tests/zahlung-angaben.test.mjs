// js/zahlung-angaben.js mit js/zahlung-drin.js und beiden Buchungsseiten (K-4533): nach Ablehnung durch
// die Bank, Zurueck und Neuladen stehen Zimmer, Tag und Angaben wieder da, nach "Bezahlen" steht sofort
// ein Text. Echter Code auf echten Code; fetch, Drop-in und Bank sind gestellt, alle Angaben erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, lagerMit, quelle, ruhe, ok, gebucht, aktion, speicher, API, START, VORGANG, START_GUT, MINUTE } from './zahlung-drin-stub.mjs';

const DATEI = 'js/zahlung-angaben.js';
const SCHLUESSEL = 'amZahlungAngaben.v1';
const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-mubrig-kurtaxe.json'));
const ERSTES = ANGEBOTE.offers.find((o) => o.ratePlanCode === 'NONREFBB_IBE');
const SUCHE = `?arrival=2027-02-14&departure=2027-02-17&adults=2&room=${ERSTES.unitGroupId}&rate=${ERSTES.ratePlanCode}`;
const ANGEBOT = JSON.parse(quelle('tests/fixtures/sofort-angebote.json'))[0];
const UTM = 'utm_source=meta&utm_medium=paid&utm_campaign=mulin-test';
const WERTE = ['Testvorname', 'Testnachname', 'gast@example.com', '0000000'];
const IDS = ['guest-first', 'guest-last', 'guest-email', 'guest-phone'];
const PERSON = /Testvorname|Testnachname|gast@example|0000000/;
const abgelehnt = ok({ ergebnis: 'abgelehnt' });
const beiDerBank = ok({ ergebnis: 'pruefung', bank: true });
const RUECKKEHR = `?zahlung=${VORGANG}&redirectResult=abc`;

// tab: sessionStorage, lager: localStorage; beide gehen von Seitenaufruf zu Seitenaufruf mit.
function seite({ art = 'navigate', tab = speicher(), routen = {}, angebote = ANGEBOTE, ...opts } = {}) {
  const s = drin({ einrichten: false, ...opts, routen: { start: (b) => ok({ ...START_GUT, betrag: b.anzeige }),
    '/api/offers': ok({ ...angebote, zahlung: 'drin' }), '/api/check-payment': ok({ paid: false }), '/health': ok({}), ...routen } });
  s.tab = tab;
  s.angebote = [];
  Object.assign(s.fenster, { HOTELMULIN_API_BASE: API, sessionStorage: tab, plausible() {}, gtag() {}, scrollTo() {},
    performance: { getEntriesByType: () => [{ type: art }] }, amMeta: { event() {}, tracking: () => null },
    MutationObserver: class { observe() {} } });
  s.doc.createTextNode = (t) => { const k = s.doc.createElement('#text'); k.textContent = t; return k; };
  s.gemerkteAngaben = () => (tab.m.has(SCHLUESSEL) ? JSON.parse(tab.m.get(SCHLUESSEL)) : null);
  s.fertig = async () => { await ruhe(); await ruhe(); await s.vor(1); };
  return s;
}

const SEITEN = {
  start: {
    suche: `${SUCHE}&${UTM}`,
    async oeffnen(opts) {
      const s = seite(opts).laden('js/deeplink.js', DATEI, 'js/zahlung.js', 'js/booking.js');
      await s.fertig();
      s.felder = () => IDS.map((id) => s.doc.getElementById(id).value);
      s.offen = () => s.doc.getElementById('guestForm').style.display === 'block';
      s.absenden = async (werte) => {
        if (werte) IDS.forEach((id, i) => { s.doc.getElementById(id).value = werte[i]; });
        s.doc.getElementById('confirmBookingBtn').click();
        await s.fertig();
      };
      return s;
    },
  },
  sofort: {
    suche: `?${UTM}`,
    async oeffnen(opts) {
      const s = seite(opts);
      s.fenster.amSofortAngebote = [opts.angebot || ANGEBOT];
      s.laden('js/deeplink.js', 'js/sofort-kern.js', DATEI, 'js/zahlung.js', 'js/sofort-buchen.js', 'js/sofort-seite.js');
      await s.fertig();
      const liste = s.doc.getElementById('sofortListe');
      const form = () => liste.alle((k) => k.tagName === 'FORM')[0];
      const eingaben = () => form().alle((k) => k.tagName === 'INPUT');
      s.liste = liste;
      s.felder = () => (form() ? eingaben().map((k) => k.value) : null);
      s.offen = () => !!form();
      s.gewaehlt = () => liste.alle((k) => k.getAttribute('data-tag') && k.getAttribute('aria-pressed') === 'true').map((k) => k.getAttribute('data-tag'));
      s.absenden = async (werte) => {
        if (werte) {
          liste.alle((k) => k.getAttribute('data-tag'))[1].click();
          await s.fertig();
          eingaben().forEach((k, i) => { k.value = werte[i]; });
        }
        form().ausloesen('submit');
        await s.fertig();
      };
      return s;
    },
  },
};

const weiter = (s) => ({ tab: s.tab, lager: s.lager, uhr: s.uhr });

for (const [name, { oeffnen, suche }] of Object.entries(SEITEN)) {
  const bisZurBank = async (mehr = {}) => {
    const s = await oeffnen({ suche, routen: { zahlen: aktion, ...mehr } });
    await s.absenden(WERTE);
    await s.zahlen();
    assert.deepEqual(s.spur.ziele, ['https://bank.example.test/3ds']);
    return s;
  };

  test(`${name}: lehnt die Bank ab, fuehrt ein Klick zum ausgefuellten Formular, der naechste zur Zahlung`, async () => {
    const erste = await bisZurBank();
    const zurueck = await oeffnen({ ...weiter(erste), suche: RUECKKEHR, routen: { details: abgelehnt } });
    assert.equal(zurueck.sicht, 'abgelehnt');
    assert.match(zurueck.dialogDrin.textContent, /Ihre Angaben sind noch da/);
    assert.ok(!zurueck.knopfDrin('neu'));
    zurueck.knopfDrin('wieder').click();
    assert.equal(zurueck.neuGeladen, 1);

    const neu = await oeffnen({ ...weiter(erste), art: 'reload', suche: '' });
    assert.deepEqual([neu.offen(), neu.felder(), neu.sicht, neu.spur.posts.filter((p) => /zahlung/.test(p.url)).length], [true, WERTE, null, 0]);
    await neu.absenden();
    const [alt, jetzt] = [erste, neu].map((s) => s.wege('start')[0].body);
    assert.deepEqual({ ...jetzt, sitzung: '' }, { ...alt, sitzung: '' });
    assert.equal(jetzt.campaign.utm_campaign, 'mulin-test');
    assert.equal(neu.wege('start').length, 1);
  });

  test(`${name}: auch Schliessen und Escape nach der Ablehnung fuehren zum Formular zurueck`, async () => {
    for (const weg of ['zu', 'Escape']) {
      const erste = await bisZurBank();
      const s = await oeffnen({ ...weiter(erste), suche: RUECKKEHR, routen: { details: abgelehnt } });
      if (weg === 'zu') s.knopfDrin('zu').click(); else s.dialogDrin.ausloesen('keydown', { key: weg });
      assert.deepEqual([s.sicht, s.neuGeladen], [null, 1], weg);
    }
  });

  test(`${name}: Zurueck von der Bank: solange die Zahlung offen ist kein Formular, nach dem Abbruch wieder da`, async () => {
    const erste = await bisZurBank();
    const s = await oeffnen({ ...weiter(erste), art: 'back_forward', suche: '', routen: { stand: (b) => (b.abbrechen ? abgelehnt : beiDerBank) } });
    assert.deepEqual([s.sicht, s.offen()], ['bank', false]);
    s.knopfDrin('zu').click();
    assert.equal(s.neuGeladen, undefined, 'offen: Schliessen laedt nicht neu');
    const t = await oeffnen({ ...weiter(erste), art: 'back_forward', suche: '', routen: { stand: (b) => (b.abbrechen ? abgelehnt : beiDerBank) } });
    t.knopfDrin('abbrechen').click();
    await ruhe();
    assert.equal(t.sicht, 'abgebrochen');
    t.knopfDrin('wieder').click();
    assert.equal(t.neuGeladen, 1);
    const neu = await oeffnen({ ...weiter(erste), art: 'reload', suche: '' });
    assert.deepEqual([neu.offen(), neu.felder()], [true, WERTE]);
  });

  test(`${name}: Neuladen bei offenem Kartenformular bringt das Formular wieder, ein neuer Aufruf nicht`, async () => {
    const erste = await oeffnen({ suche });
    await erste.absenden(WERTE);
    const neu = await oeffnen({ ...weiter(erste), art: 'reload', suche });
    assert.deepEqual([neu.felder(), neu.sicht], [WERTE, null]);
    const frisch = await oeffnen({ ...weiter(erste), art: 'navigate', suche: '' });
    assert.ok(!frisch.felder() || !frisch.felder().join(''));
    assert.equal(frisch.gemerkteAngaben(), null);
  });

  test(`${name}: nach der Buchung, der Klaerung und dem Weg ueber den Zahlungslink ist alles vergessen`, async () => {
    for (const zahlen of [gebucht, ok({ ergebnis: 'klaerung' })]) {
      const s = await oeffnen({ suche, routen: { zahlen } });
      await s.absenden(WERTE);
      assert.ok(s.gemerkteAngaben());
      await s.zahlen();
      assert.equal(s.gemerkteAngaben(), null);
    }
    const s = await oeffnen({ suche, routen: { start: { status: 409, daten: { grund: 'sonderfall' } }, '/api/bookings': 'offen' } });
    await s.absenden(WERTE);
    assert.deepEqual([s.gemerkteAngaben(), s.spur.posts.filter((p) => p.url.endsWith('/api/bookings')).length], [null, 1]);
  });

  test(`${name}: hat der Server inzwischen gebucht, gibt es kein ausgefuelltes Formular`, async () => {
    const erste = await bisZurBank();
    for (const gemeldet of [false, true]) {
      const lager = lagerMit({ gemeldet });
      const s = await oeffnen({ ...weiter(erste), lager, art: 'reload', suche: '', routen: { stand: 'offen' } });
      assert.ok(!s.felder() || !s.felder().join(''), String(gemeldet));
    }
  });

  test(`${name}: nach einer Stunde ist es weg, auch im offenen Tab`, async () => {
    const erste = await oeffnen({ suche });
    await erste.absenden(WERTE);
    await erste.vor(59 * MINUTE);
    assert.ok(erste.gemerkteAngaben());
    await erste.vor(2 * MINUTE);
    assert.equal(erste.tab.m.has(SCHLUESSEL), false);
  });

  test(`${name}: Angaben zur Person liegen nur im Tab, nie im dauerhaften Speicher`, async () => {
    const s = await bisZurBank();
    assert.match(s.tab.m.get(SCHLUESSEL), PERSON);
    assert.ok(![...s.lager.m.values()].some((v) => PERSON.test(v)));
  });

  test(`${name}: gesperrter oder verfaelschter Speicher stoert weder Seite noch Zahlung`, async () => {
    const s = await oeffnen({ suche, tab: speicher(true) });
    await s.absenden(WERTE);
    assert.equal(s.sicht, 'zahlen');
    for (const inhalt of ['', '{', 'null', '[]', '{"v":1}', JSON.stringify({ v: 1, zeit: START + 9e9, seite: name, auswahl: {}, gast: {} }), JSON.stringify({ v: 1, zeit: START, seite: name, auswahl: {}, gast: {} })]) {
      const tab = speicher();
      tab.m.set(SCHLUESSEL, inhalt);
      const t = await oeffnen({ suche, tab, art: 'reload' });
      await t.absenden(WERTE);
      assert.equal(t.sicht, 'zahlen', inhalt);
    }
  });
}

test('start: Extras und Code kommen wieder, das Kaestchen zum Newsletter nicht', async () => {
  const code = ok({ valid: true, discount: 0.1, label: '10%' });
  const s = await SEITEN.start.oeffnen({ suche: SUCHE, routen: { '/api/validate-promo': code } });
  const tab = speicher();
  tab.m.set(SCHLUESSEL, JSON.stringify({ v: 1, zeit: START, seite: 'start', gast: Object.fromEntries(IDS.map((id, i) => [id, WERTE[i]])),
    auswahl: { suche: SUCHE, zimmer: ERSTES.unitGroupId, art: 'Non-Refundable', extras: ['beer', 'gibtsnicht'], code: 'TEST10' } }));
  const t = await SEITEN.start.oeffnen({ tab, art: 'reload', suche: '', routen: { '/api/validate-promo': code } });
  await t.absenden();
  await s.absenden(WERTE);
  const [ohne, mit] = [s, t].map((x) => x.wege('start')[0].body);
  assert.deepEqual([ohne.upsells, mit.upsells.length], [[], 1]);
  assert.match(mit.comment, /Promo: TEST10/);
  assert.ok(!('newsletter' in mit));
  const m = t.gemerkteAngaben().auswahl;
  assert.deepEqual([m.extras, m.code], [mit.upsells, 'TEST10']);
});

test('start: gibt es die Rate nicht mehr, dasselbe Zimmer mit denselben Bedingungen; ohne Zimmer nur die Angaben', async () => {
  const erste = await SEITEN.start.oeffnen({ suche: SUCHE });
  await erste.absenden(WERTE);
  const ohneRate = { ...ANGEBOTE, offers: ANGEBOTE.offers.map((o) => (o === ERSTES ? { ...o, ratePlanId: 'MUBRIG-NONREF_NEU', ratePlanCode: 'NONREF_NEU' } : o)) };
  const s = await SEITEN.start.oeffnen({ ...weiter(erste), art: 'reload', suche: '', angebote: ohneRate });
  await s.absenden();
  assert.equal(s.wege('start')[0].body.ratePlanId, 'MUBRIG-NONREF_NEU');
  const belegt = { ...ANGEBOTE, offers: ANGEBOTE.offers.map((o) => ({ ...o, unitGroupId: 'MUBRIG-ANDERES' })) };
  const t = await SEITEN.start.oeffnen({ ...weiter(erste), lager: speicher(), art: 'reload', suche: '', angebote: belegt });
  assert.deepEqual([t.offen(), t.felder()], [false, WERTE]);
});

test('start: der Sprung zur Zimmerliste holt den Gast nicht vom Formular weg, eine neue Suche springt wie bisher', async () => {
  const erste = await SEITEN.start.oeffnen({ suche: SUCHE });
  await erste.absenden(WERTE);
  const s = await SEITEN.start.oeffnen({ ...weiter(erste), art: 'reload', suche: '' });
  let spruenge = 0;
  s.doc.getElementById('booking').scrollIntoView = () => { spruenge += 1; };
  await s.vor(500);
  assert.deepEqual([s.felder(), spruenge], [WERTE, 0]);
  s.doc.getElementById('bookingSearchBtn').click();
  await s.vor(500);
  assert.equal(spruenge, 1);
});

for (const [name, { oeffnen, suche }] of Object.entries(SEITEN)) {
  test(`${name}: zwei Tabs: hat der andere die Zahlung abgebrochen, bleiben die Angaben bei der Rueckkehr von der Bank`, async () => {
    const erste = await oeffnen({ suche, routen: { zahlen: aktion } });
    await erste.absenden(WERTE);
    await erste.zahlen();
    const s = await oeffnen({ ...weiter(erste), lager: lagerMit({ vorgang: '' }), suche: RUECKKEHR, routen: { details: abgelehnt } });
    assert.deepEqual([s.sicht, !!s.knopfDrin('wieder'), !!s.gemerkteAngaben()], ['abgelehnt', true, true]);
  });
}

test('sofort: nur mit wiederhergestellten Angaben bestimmt die Seite die Stelle, sonst der Browser', async () => {
  const erste = await SEITEN.sofort.oeffnen({ suche: '' });
  assert.equal(erste.fenster.history.scrollRestoration, 'auto');
  await erste.absenden(WERTE);
  const s = await SEITEN.sofort.oeffnen({ ...weiter(erste), art: 'reload', suche: '' });
  assert.equal(s.fenster.history.scrollRestoration, 'manual');
});

test('sofort: derselbe Tag, nicht der vorgewaehlte; belegt bleibt belegt', async () => {
  const erste = await SEITEN.sofort.oeffnen({ suche: '' });
  await erste.absenden(WERTE);
  const tag = erste.gewaehlt();
  assert.equal(tag.length, 1);
  const s = await SEITEN.sofort.oeffnen({ ...weiter(erste), art: 'reload', suche: '' });
  assert.deepEqual(s.gewaehlt(), tag);
  const t = await SEITEN.sofort.oeffnen({ ...weiter(erste), art: 'reload', suche: '', angebote: { ...ANGEBOTE, offers: [] } });
  assert.match(t.liste.textContent, /ausgebucht/);
  assert.equal(t.offen(), false);
});

test('sofort: die gewaehlte flexible Rate bleibt gewaehlt', async () => {
  const angebot = { ...ANGEBOT, rate_flex: 'STANDARDBB_IBE' };
  const raten = (s) => s.liste.alle((k) => /sf-rate$/.test(k.className));
  const erste = await SEITEN.sofort.oeffnen({ suche: '', angebot });
  erste.liste.alle((k) => k.getAttribute('data-tag'))[1].click();
  await erste.fertig();
  assert.equal(raten(erste).length, 2);
  raten(erste)[0].click();
  erste.liste.alle((k) => k.tagName === 'INPUT').forEach((k, i) => { k.value = WERTE[i]; });
  await erste.absenden();
  const s = await SEITEN.sofort.oeffnen({ ...weiter(erste), art: 'reload', suche: '', angebot });
  assert.deepEqual(raten(s).map((k) => k.getAttribute('aria-pressed')), ['true', 'false']);
  await s.absenden();
  const [alt, neu] = [erste, s].map((x) => x.wege('start')[0].body);
  assert.deepEqual([neu.ratePlanId, neu.anzeige, neu.booker], [alt.ratePlanId, alt.anzeige, alt.booker]);
});

test('nach "Bezahlen" steht sofort "Wir pruefen Ihre Zahlung", in beiden Sprachen; eine Ablehnung zeichnet neu', async () => {
  for (const sprache of ['de', 'en']) {
    const s = drin({ routen: { zahlen: 'offen' } });
    await s.starten({ sprache });
    s.dialogDrin.scrollTop = 300;
    s.zahlknopf().click();
    const [h, p] = s.dialogDrin.children[1].children;
    assert.deepEqual([h.textContent, p.textContent], [...s.drin.TEXTE[sprache].pruefung.slice(0, 2)]);
    assert.deepEqual([s.dialogDrin.scrollTop, s.sicht, !!s.zahlknopf()], [0, 'zahlen', true], 'das Drop-in bleibt fuer die Weiterleitung stehen');
  }
  const s = drin({ routen: { zahlen: abgelehnt } });
  await s.starten();
  await s.zahlen();
  assert.equal(s.sicht, 'abgelehnt');
  s.knopfDrin('nochmals').click();
  await s.vor(1);
  assert.equal(s.dialogDrin.children[1].children[0].textContent, s.drin.TEXTE.de.zahlen[0]);
});

test('beim Abbrechen steht sofort derselbe Text; bleibt es ungewiss, kommt der alte zurueck', async () => {
  let los;
  const s = drin({ routen: { zahlen: 'bricht', stand: beiDerBank } });
  await s.starten();
  await s.zahlen();
  await s.vor(2500);
  assert.equal(s.sicht, 'bank');
  const echt = s.fenster.fetch;
  s.fenster.fetch = (u, i) => echt(u, i).then((r) => new Promise((gut) => { los = () => gut(r); }));
  const titel = () => s.dialogDrin.children[1].children[0].textContent;
  s.knopfDrin('abbrechen').click();
  assert.equal(titel(), s.drin.TEXTE.de.pruefung[0]);
  await ruhe();
  los();
  await ruhe();
  assert.deepEqual([s.sicht, titel()], ['bank', s.drin.TEXTE.de.bank[0]]);
});

test('Datei: ES5, nur ihr Speicherschluessel und der des Vorgangs; beide Seiten laden sie vor dem Modul', () => {
  const code = quelle(DATEI);
  assert.equal(/innerHTML|console\.|=>|\b(let|const) |fetch|\u2014|\u00df/.exec(code), null);
  assert.deepEqual([...new Set(code.match(/am[A-Z]\w+\.v\d/g))], [SCHLUESSEL, 'amZahlungDrin.v1']);
  assert.ok(!/localStorage\.(set|remove)Item/.test(code));
  for (const html of ['index.html', 'sofortbuchung.html']) {
    assert.match(quelle(html), /js\/zahlung-angaben\.js\?v=\w+" defer><\/script>\s*<script src="\.\/js\/zahlung-drin\.js/, html);
  }
  assert.ok(quelle('js/booking.min.js').includes('amZahlungAngaben'));
});
