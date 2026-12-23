// Einbau der Zahlung in der Seite (Bauplan mulin-zahlung-eingebettet, Verdrahtung), echter Code auf
// echten Code: booking.js und sofort-buchen.js mit js/zahlung-drin.js und js/zahlung.js. fetch, Drop-in
// und Bank sind gestellt, alle Angaben erfunden.
import test from 'node:test';
import assert from 'node:assert/strict';
import { drin, lagerMit, quelle, ruhe, ok, gebucht, speicher, API, START, VORGANG, NUMMER, START_GUT } from './zahlung-drin-stub.mjs';
import { LINK } from './zahlung-stub.mjs';

const ANGEBOTE = JSON.parse(quelle('tests/fixtures/offers-mubrig-kurtaxe.json'));
const ERSTES = ANGEBOTE.offers.find((o) => o.ratePlanCode === 'NONREFBB_IBE');
const SUCHE = `?arrival=2027-02-14&departure=2027-02-17&adults=2&room=${ERSTES.unitGroupId}&rate=${ERSTES.ratePlanCode}`;
const ANGEBOT = JSON.parse(quelle('tests/fixtures/sofort-angebote.json'))[0];
const AUSWAHL = { angebot: ANGEBOT, offer: ERSTES, anreise: '2027-02-14', abreise: '2027-02-17', erwachsene: 2, kinder: 0 };
const BUCHUNG = { success: true, confirmationId: 'TEST-0002', reservationId: 'TEST-0002-1', propertyId: 'MUBRIG', paymentRequired: true, paymentLink: LINK };
const GAST = { 'guest-first': 'Testvorname', 'guest-last': 'Testnachname', 'guest-email': 'gast@example.com', 'guest-phone': '' };
const FELD = { vorname: 'Testvorname', nachname: 'Testnachname', email: 'gast@example.com', telefon: '' };
const SUMME = 49200;  // 472.80 Zimmer plus 19.20 Kurtaxe, wie auf der Seite
const ALT = JSON.stringify({ v: 1, res: 'TEST-0003-1', buchung: 'TEST-0003', haus: 'MUBRIG', link: LINK, betrag: 472.8, waehrung: 'CHF', zeit: START - 600000, sprache: 'de', gemeldet: false });

// Eine Seite mit beiden Modulen. zahlung: Wert des Feldes in der Angebotsantwort, undefined laesst es weg.
function seite({ zahlung, modul = true, routen = {}, ...opts } = {}) {
  const angebote = zahlung === undefined ? ANGEBOTE : { ...ANGEBOTE, zahlung };
  const s = drin({ einrichten: false, ...opts, routen: {
    start: (body) => ok({ ...START_GUT, betrag: body.anzeige }), '/api/offers': ok(angebote),
    '/api/bookings': { status: 201, daten: BUCHUNG }, '/api/check-payment': ok({ paid: false }), '/health': ok({}), ...routen } });
  if (!modul) delete s.fenster.amZahlungDrin;
  s.meta = []; s.plausible = []; s.gtag = [];
  Object.assign(s.fenster, { HOTELMULIN_API_BASE: API, plausible: (n, o) => s.plausible.push([n, structuredClone(o.props)]), gtag: (...a) => s.gtag.push(structuredClone(a)),
    amMeta: { event: (n, d) => s.meta.push([n, { ...d }]), tracking: () => null },
    MutationObserver: class {
      constructor(f) { this.f = f; }
      observe(ziel) {
        for (const n of ['appendChild', 'removeChild']) {
          const echt = ziel[n];
          ziel[n] = (k) => { const r = echt.call(ziel, k); queueMicrotask(() => this.f([])); return r; };
        }
      }
    } });
  s.doc.querySelector = (wahl) => (/^\.amzd?-grund$/.test(wahl) ? s.doc.body.alle((k) => k.className === wahl.slice(1))[0] || null : null);
  s.doc.createTextNode = (t) => { const k = s.doc.createElement('#text'); k.textContent = t; return k; };
  Object.defineProperty(s.location, 'href', { get: () => 'https://example.test/', set: (z) => s.spur.ziele.push(z) });
  s.bestellt = () => s.spur.posts.filter((p) => p.url === API + '/api/bookings').map((p) => p.body);
  s.zahlwege = () => s.spur.posts.filter((p) => p.url.includes('/api/zahlung/')).map((p) => p.url.split('/').pop());
  s.anzahl = (name) => s.meta.filter((e) => e[0] === name).length;
  s.sichtbar = () => ['amzd-grund', 'amz-grund'].filter((k) => s.doc.body.alle((x) => x.className === k && x.style.display !== 'none').length);
  s.fertig = async () => { await ruhe(); await ruhe(); await s.vor(1); };
  s.schliessen = async () => { s.dialogDrin.alle((k) => k.tagName === 'BUTTON' && /amzd-x/.test(k.className))[0].click(); await ruhe(); };
  return s;
}

const SEITEN = {
  start: {
    async oeffnen(opts) {
      const s = seite({ suche: SUCHE, ...opts }).laden('js/deeplink.js', 'js/zahlung.js', 'js/booking.js');
      await ruhe();
      s.knopfSeite = s.doc.getElementById('confirmBookingBtn');
      s.hinweis = () => s.doc.getElementById('payHint').textContent;
      s.aufschrift = () => s.knopfSeite.innerHTML.replace(/<svg[\s\S]*<\/svg>\s*/, '');
      s.absenden = async () => {
        for (const [id, wert] of Object.entries(GAST)) s.doc.getElementById(id).value = wert;
        s.knopfSeite.click();
        await s.fertig();
      };
      return s;
    },
  },
  sofort: {
    async oeffnen(opts = {}) {
      const s = seite(opts).laden('js/sofort-kern.js', 'js/zahlung.js', 'js/sofort-buchen.js');
      const kasten = s.doc.createElement('div');
      s.neu = () => {
        s.fenster.amSofortBuchen.oeffnen(kasten, opts.zahlung === undefined ? AUSWAHL : { ...AUSWAHL, zahlung: opts.zahlung });
        s.form = kasten.alle((k) => k.tagName === 'FORM')[0];
        s.knopfSeite = s.form.alle((k) => k.tagName === 'BUTTON')[0];
      };
      s.neu();
      s.hinweis = () => s.form.alle((k) => k.getAttribute('class') === 'sofort-buchen-zahlung')[0].textContent;
      s.aufschrift = () => s.knopfSeite.textContent;
      s.absenden = async () => {
        for (const f of s.form.alle((k) => k.tagName === 'INPUT')) f.value = FELD[f.getAttribute('name')] || '';
        if (!s.knopfSeite.disabled) s.form.ausloesen('submit');
        await s.fertig();
      };
      await ruhe();
      return s;
    },
  },
};

const spur = (s) => ({ posts: s.spur.posts, ziele: s.spur.ziele, meta: s.meta, plausible: s.plausible, gtag: s.gtag, aufschrift: s.aufschrift(),
  hinweis: s.hinweis(), ansicht: s.ansicht, gemerkt: s.gemerkt, gefangen: s.spur.gefangen, kopf: s.kopf.length });

for (const [name, { oeffnen }] of Object.entries(SEITEN)) {
  test(`${name}: ohne das Feld zahlung laeuft alles wie ohne das Modul`, async () => {
    const heute = await oeffnen({ modul: false });
    await heute.absenden();
    assert.equal(heute.bestellt().length, 1);
    assert.deepEqual(heute.spur.ziele, [LINK]);
    for (const zahlung of [undefined, '', 'an', 'DRIN', true, null]) {
      const s = await oeffnen({ zahlung });
      const vorher = [s.aufschrift(), s.hinweis()];
      await s.absenden();
      assert.deepEqual(spur(s), spur(heute), String(zahlung));
      assert.match(vorher[1], /90 Minuten/, String(zahlung));
      assert.deepEqual([s.zahlwege(), s.stand], [[], null], String(zahlung));
    }
  });

  test(`${name}: fehlt das Modul trotz Feld, bleibt der heutige Weg`, async () => {
    const s = await oeffnen({ zahlung: 'drin', modul: false });
    assert.match(s.hinweis(), /90 Minuten/);
    await s.absenden();
    assert.deepEqual([s.bestellt().length, s.spur.ziele], [1, [LINK]]);
  });

  test(`${name}: mit dem Feld zahlt der Gast in der Seite, mit genau der gezeigten Summe`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    assert.equal(s.aufschrift(), 'Weiter zur Zahlung · CHF 492.00');
    assert.ok(!/90 Minuten|Zahlungsseite|Reservierung/.test(s.hinweis()), s.hinweis());
    assert.match(s.hinweis(), /erst mit der erfolgreichen Zahlung/);
    await s.absenden();
    assert.deepEqual([s.sicht, s.zahlwege(), s.bestellt()], ['zahlen', ['start'], []]);
    const body = s.wege('start')[0].body;
    assert.deepEqual([body.anzeige, body.seite, body.ratePlanId, body.booker.email], [SUMME, name, ERSTES.ratePlanId, 'gast@example.com']);
    await s.zahlen();
    assert.deepEqual([s.sicht, s.zahlwege(), s.bestellt(), s.spur.ziele], ['gebucht', ['start', 'zahlen'], [], []]);
    assert.deepEqual(['booking_confirmed', 'payment_completed'].map(s.anzahl), [1, 1]);
    assert.deepEqual(s.meta.find((e) => e[0] === 'payment_completed')[1], { booking_id: NUMMER, total_price: 492, currency: 'CHF' });
    assert.deepEqual(s.plausible.filter((e) => /^zahlung_drin_/.test(e[0])).map((e) => e[0]), ['zahlung_drin_gezeigt', 'zahlung_drin_gesendet', 'zahlung_drin_ok']);
    assert.ok(!JSON.stringify([s.plausible, s.gtag, s.meta]).match(/gast@|Testvorname|Testnachname/));
  });

  test(`${name}: nach der Buchung fuehrt ein zweiter Klick zu keiner zweiten`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    await s.absenden();
    await s.zahlen();
    await s.schliessen();
    if (s.neu) s.neu();
    await s.absenden();
    assert.deepEqual([s.zahlwege(), s.bestellt(), s.sicht], [['start', 'zahlen'], [], null]);
  });

  test(`${name}: Rueckfall bucht genau einmal, mit demselben Body und denselben Ereignissen wie heute`, async () => {
    const heute = await oeffnen({ modul: false });
    await heute.absenden();
    const s = await oeffnen({ zahlung: 'drin', routen: { start: { status: 409, daten: { grund: 'sonderfall' } } } });
    await s.absenden();
    assert.deepEqual(s.bestellt(), heute.bestellt());
    assert.deepEqual([s.spur.ziele, s.dialogDrin], [[LINK], null]);
    assert.deepEqual(s.meta.filter((e) => !/^zahlung_drin_/.test(e[0])), heute.meta);
    assert.deepEqual(s.plausible.filter((e) => !/^zahlung_drin_/.test(e[0])), heute.plausible);
    assert.deepEqual(s.plausible.filter((e) => /^zahlung_drin_/.test(e[0])).map((e) => [e[0], e[1].step]), [['zahlung_drin_rueckfall', 'sonderfall']]);
  });

  test(`${name}: ein neuer Preis fuehrt zu "neu suchen", nie in den alten Weg`, async () => {
    for (const grund of ['betrag', 'angebot']) {
      const s = await oeffnen({ zahlung: 'drin', routen: { start: { status: 409, daten: { grund } } } });
      await s.absenden();
      assert.deepEqual([s.sicht, s.bestellt(), s.spur.ziele], ['geaendert', [], []], grund);
    }
  });

  test(`${name}: schliesst der Gast den Dialog, ist der Knopf frei und nichts gebucht`, async () => {
    const s = await oeffnen({ zahlung: 'drin' });
    await s.absenden();
    await s.schliessen();
    assert.deepEqual([s.sicht, s.knopfSeite.disabled, s.aufschrift(), s.bestellt()], [null, false, 'Weiter zur Zahlung · CHF 492.00', []]);
    await s.absenden();
    assert.equal(s.sicht, 'zahlen');
  });

  // Aus beiden Wegen etwas offen: erst die Zahlung in der Seite, dann der alte Stand, nie beide.
  const beide = () => { const l = lagerMit(); l.m.set('amZahlung.v1', ALT); return l; };

  test(`${name}: aus beiden Wegen offen, beim Laden zuerst das neue Modul, nie zwei Dialoge`, async () => {
    const s = await oeffnen({ lager: beide(), suche: '', routen: { stand: ok({ ergebnis: 'klaerung' }) } });
    await s.fertig();
    assert.deepEqual([s.sicht, s.sichtbar()], ['klaerung', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual([s.sichtbar(), s.ansicht], [['amz-grund'], 'offen']);
  });

  test(`${name}: aus beiden Wegen offen, nach der Zurueck-Taste ebenso`, async () => {
    const s = await oeffnen({ suche: '', routen: { stand: ok({ ergebnis: 'klaerung' }) } });
    assert.deepEqual(s.sichtbar(), []);
    for (const [k, v] of beide().m) s.lager.m.set(k, v);
    await s.zurueckAusSpeicher();
    await s.fertig();
    assert.deepEqual([s.sicht, s.sichtbar()], ['klaerung', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
  });

  test(`${name}: der Stand des alten Wegs kommt erst waehrend der neuen Zahlung an und wartet`, async () => {
    const lager = speicher();
    lager.m.set('amZahlung.v1', ALT);
    let spaet;
    const s = await oeffnen({ zahlung: 'drin', lager });
    const alt = s.doc.body.alle((k) => k.className === 'amz-grund')[0];
    assert.ok(alt, 'der alte Dialog steht allein');
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
    s.doc.body.removeChild(alt);
    await s.absenden();
    s.doc.body.appendChild(alt);
    await ruhe();
    spaet = s.sichtbar();
    assert.deepEqual([s.sicht, spaet], ['zahlen', ['amzd-grund']]);
    await s.schliessen();
    assert.deepEqual(s.sichtbar(), ['amz-grund']);
  });

  test(`${name}: Rueckkehr von der Bank, Kauf genau einmal, auch wenn das Feld inzwischen fehlt`, async () => {
    const lager = lagerMit();
    const erste = await oeffnen({ lager, suche: `?zahlung=${VORGANG}&redirectResult=abc` });
    await erste.fertig();
    const zweite = await oeffnen({ lager, suche: `?zahlung=${VORGANG}` });
    await zweite.fertig();
    assert.deepEqual([erste.sicht, erste.zahlwege(), zweite.sicht], ['gebucht', ['details'], 'gebucht']);
    assert.equal(erste.anzahl('payment_completed') + zweite.anzahl('payment_completed'), 1);
    assert.equal(erste.anzahl('booking_confirmed') + zweite.anzahl('booking_confirmed'), 1);
  });
}

// Bei der Rueckkehr von der Bank gibt es noch kein Formular, das zaehlen koennte: der Haken der Seite zaehlt.
test('sofort: sofort_gebucht genau einmal, im Dialog, nach der Rueckkehr von der Bank und beim naechsten Besuch', async () => {
  const gezaehlt = (s) => s.plausible.filter((e) => e[0] === 'sofort_gebucht').map((e) => e[1]);
  const { oeffnen } = SEITEN.sofort;
  const imDialog = await oeffnen({ zahlung: 'drin' });
  await imDialog.absenden();
  await imDialog.zahlen();
  assert.deepEqual([imDialog.sicht, gezaehlt(imDialog).length, gezaehlt(imDialog)[0].angebot], ['gebucht', 1, ANGEBOT.id]);

  const lager = lagerMit();
  const zurueck = await oeffnen({ lager, suche: `?zahlung=${VORGANG}&redirectResult=abc` });
  await zurueck.fertig();
  assert.deepEqual([zurueck.sicht, gezaehlt(zurueck).length, zurueck.anzahl('booking_confirmed')], ['gebucht', 1, 1]);
  await zurueck.zurueckAusSpeicher();
  await zurueck.fertig();
  const nochmals = await oeffnen({ lager, suche: `?zahlung=${VORGANG}` });
  await nochmals.fertig();
  assert.deepEqual([nochmals.sicht, gezaehlt(zurueck).length, gezaehlt(nochmals).length], ['gebucht', 1, 0]);

  const abgelehnt = await oeffnen({ lager: lagerMit(), suche: `?zahlung=${VORGANG}&redirectResult=abc`, routen: { details: ok({ ergebnis: 'abgelehnt' }) } });
  await abgelehnt.fertig();
  assert.deepEqual(gezaehlt(abgelehnt), []);
  assert.deepEqual(gezaehlt(await oeffnen({})), []);
});

test('start: eine Buchung aus einem frueheren Besuch laesst die vorausgewaehlte Suche stehen', async () => {
  // Die Angebote stehen schon, wenn die Buchung bestaetigt wird: erst die zweite Abfrage sagt gebucht.
  const s = await SEITEN.start.oeffnen({ zahlung: 'drin', lager: lagerMit(), routen: { stand: (body, nr) => (nr < 2 ? ok({ ergebnis: 'pruefung' }) : gebucht) } });
  assert.equal(s.sicht, 'pruefung');
  await s.vor(5000);
  assert.equal(s.sicht, 'gebucht');
  assert.ok(s.doc.getElementById('offersGrid').innerHTML.length > 100);
  assert.equal(s.aufschrift(), 'Weiter zur Zahlung · CHF 492.00');
});

test('start: booking_confirmed traegt die Quelle aus dem Deep Link wie auf dem heutigen Weg', async () => {
  const quellen = [];
  for (const zahlung of [undefined, 'drin']) {
    const s = await SEITEN.start.oeffnen({ zahlung, suche: SUCHE + '&utm_source=meta&utm_medium=paid&utm_campaign=mulin-test' });
    await s.absenden();
    if (zahlung) await s.zahlen();
    const e = s.gtag.filter((a) => a[1] === 'booking_confirmed');
    assert.equal(e.length, 1);
    quellen.push(e[0][2].booking_source);
  }
  assert.ok(quellen[0]);
  assert.equal(quellen[1], quellen[0]);
});

test('start: der Hinweis folgt der Sprache, die Stornofrist bleibt', async () => {
  const s = await SEITEN.start.oeffnen({ zahlung: 'drin', sprache: 'en', suche: SUCHE.replace(/&rate=[^&]*/, '') });
  s.fenster.getLang = () => 'en';
  s.doc.hoerer.languageChanged.forEach((f) => f());
  assert.match(s.hinweis(), /^You pay the full amount by card or Twint now\. Your booking is only made once the payment has gone through\./);
});

test('beide Seiten laden das Modul vor js/zahlung.js, mit Versionszaehler', () => {
  for (const datei of ['index.html', 'sofortbuchung.html']) {
    assert.match(quelle(datei), /<script src="\.\/js\/zahlung-drin\.js\?v=\w+" defer><\/script>\s*<script src="\.\/js\/zahlung\.js\?v=/, datei);
  }
  const min = quelle('js/booking.min.js');
  for (const wort of ['amZahlungDrin', 'amzd-grund', 'erst mit der erfolgreichen Zahlung']) assert.ok(min.includes(wort), wort);
});

test('CSP: genau die Live-Hosts des Drop-ins, kein Testhost, kein Platzhalter', () => {
  const CDN = 'https://checkoutshopper-live.cdn.adyen.com', SHOPPER = 'https://checkoutshopper-live.adyen.com', MESSUNG = 'https://checkoutanalytics-live.adyen.com';
  const soll = { 'script-src': [CDN], 'style-src': [CDN], 'connect-src': [MESSUNG, SHOPPER, CDN], 'frame-src': [SHOPPER] };
  for (const datei of ['index.html', 'sofortbuchung.html']) {
    const csp = /Content-Security-Policy" content="([^"]+)"/.exec(quelle(datei))[1];
    const ist = Object.fromEntries(csp.split(';').map((d) => d.trim().split(/\s+/)).map(([n, ...q]) => [n, q.filter((x) => /checkout(shopper|analytics)/.test(x)).sort()]));
    for (const [n, q] of Object.entries(soll)) assert.deepEqual(ist[n], q, datei + ' ' + n);
    assert.ok(!/adyen[^ ;]*test|test[^ ;]*adyen|\*\.adyen|\*\.cdn/.test(csp), datei);
  }
});
