/*
 * Meta-Pixel und Klick-ID-Erfassung.
 *
 * Zwei Aufgaben, die unabhaengig voneinander funktionieren:
 *
 *  1. Klick-IDs merken. Kommt ein Gast ueber eine Anzeige, haengt in der URL ein
 *     `gclid` (Google) oder `fbclid` (Meta). Ohne Erfassung ist beim Abschluss
 *     der Buchung nicht mehr feststellbar, welche Anzeige sie gebracht hat.
 *     Die UTM-Parameter (Quelle, Medium, Kampagne) laufen im selben Speicher
 *     mit, damit auch Newsletter- und Blocker-Faelle zuzuordnen bleiben.
 *     Das braucht KEIN Pixel und laeuft deshalb ab sofort.
 *
 *  2. Das Meta-Pixel. Es laedt nur, wenn unten eine PIXEL_ID eingetragen ist.
 *     Solange die Konstante leer ist, ist dieser Teil vollstaendig still: kein
 *     Script von Meta, kein Cookie, kein Ereignis. So kann die Datei stehen,
 *     bevor das Werbekonto eingerichtet ist.
 *
 * Meta ist hier strikt Opt-in, anders als Google Analytics. Grund: `fbq` kennt
 * keine Regionslogik wie der Google Consent Mode, und `_fbp`/`_fbc` sind
 * Marketing-, nicht Analyse-Cookies. Ohne ausdrueckliche Zustimmung geht nichts
 * raus und wird nichts gespeichert.
 */
(function () {
  'use strict';

  // Datenquelle "amanthos pixel" im Business-Portfolio Amanthos (548121105749958).
  // EIN Pixel fuer alle vier Domains, nicht vier einzelne: Bei geschaetzt unter
  // 50 Conversions pro Woche und Haus kaeme keines davon je aus der Lernphase.
  // Leert man die Konstante, ist dieser Teil wieder vollstaendig still.
  var PIXEL_ID = '516536478992095';

  // GA4-Property dieser Site (index.html), fuer gtag('get', ...) unten
  // (Bauplan kauf-nach-zahlung, K1).
  var GA4_MEASUREMENT_ID = 'G-M82K4CLF9E';

  var STORE_KEY = 'am_click_ids';
  var MAX_AGE_MS = 90 * 24 * 60 * 60 * 1000;  // Google-Ads-Klickfenster
  // UTM-Parameter teilen sich Speicher, 90-Tage-Fenster, Consent-Regel und
  // 512er-Kappung mit den Klick-IDs: kein neues Storage-Objekt, keine Cookies.
  var UTM_FELDER = ['utm_source', 'utm_medium', 'utm_campaign'];
  var geladen = false;

  // Test switch (js/notrack.js): while it is on, this file acts as if there were
  // no consent: no pixel, no event, no click ids.
  function testbetrieb() {
    try { return window.amNotrack === true; } catch (e) { return false; }
  }

  function zustimmung() {
    if (testbetrieb()) { return false; }
    try {
      return window.amConsent && window.amConsent.get() === 'granted';
    } catch (e) { return false; }
  }

  // ---- Klick-IDs -----------------------------------------------------------

  // gbraid/wbraid wie gclid: Google-Klick-Kennungen auf iOS bzw. Web-zu-App
  // (Bauplan kauf-nach-zahlung, K1). Gleiche Regeln wie gclid: URL, 90 Tage,
  // nur mit Einwilligung.
  var KLICK_ID_FELDER = ['gclid', 'fbclid', 'gbraid', 'wbraid'];

  function ausUrl() {
    var out = {};
    try {
      var p = new URLSearchParams(location.search);
      KLICK_ID_FELDER.forEach(function (k) {
        var v = p.get(k);
        if (v) { out[k] = String(v).slice(0, 512); }
      });
      UTM_FELDER.forEach(function (k) {
        var v = p.get(k);
        if (v) { v = String(v).trim().slice(0, 512); }
        if (v) { out[k] = v; }
      });
    } catch (e) { /* alte Browser: dann eben nichts */ }
    return out;
  }

  var ausUrlGelesen = ausUrl();

  function gespeichert() {
    if (!zustimmung()) { return {}; }
    try {
      var roh = window.localStorage.getItem(STORE_KEY);
      if (!roh) { return {}; }
      var obj = JSON.parse(roh);
      if (!obj || typeof obj !== 'object') { return {}; }
      // Abgelaufene Eintraege sind wertlos: nach 90 Tagen ordnet Google nichts mehr zu.
      if (!obj.ts || (Date.now() - obj.ts) > MAX_AGE_MS) { return {}; }
      return obj;
    } catch (e) { return {}; }
  }

  function speichern() {
    // Ohne Zustimmung wird nichts geschrieben und nichts gelesen.
    if (!zustimmung()) { return; }
    try {
      var alt = gespeichert();
      var neu = { ts: Date.now() };
      KLICK_ID_FELDER.concat(UTM_FELDER).forEach(function (k) {
        var v = ausUrlGelesen[k] || alt[k];
        if (v) { neu[k] = v; }
      });
      // Auch UTM ohne Klick-ID wird gehalten: Newsletter-Klicks und Faelle, in
      // denen ein Blocker die fbclid schluckt, blieben sonst unsichtbar.
      if (neu.gclid || neu.fbclid || neu.gbraid || neu.wbraid ||
          neu.utm_source || neu.utm_medium || neu.utm_campaign) {
        window.localStorage.setItem(STORE_KEY, JSON.stringify(neu));
      }
    } catch (e) { /* Privatmodus: dann haelt die ID nur diese Seite lang */ }
  }

  function cookie(name) {
    try {
      var treffer = (document.cookie || '').split(';').filter(function (c) {
        return c.trim().indexOf(name + '=') === 0;
      });
      return treffer.length ? treffer[0].trim().slice(name.length + 1) : '';
    } catch (e) { return ''; }
  }

  function tracking() {
    if (!zustimmung()) { return null; }
    var alt = gespeichert();
    var out = { consent: 'granted' };
    var gclid = ausUrlGelesen.gclid || alt.gclid;
    var fbclid = ausUrlGelesen.fbclid || alt.fbclid;
    var gbraid = ausUrlGelesen.gbraid || alt.gbraid;
    var wbraid = ausUrlGelesen.wbraid || alt.wbraid;
    if (gclid) { out.gclid = gclid; }
    if (fbclid) { out.fbclid = fbclid; }
    if (gbraid) { out.gbraid = gbraid; }
    if (wbraid) { out.wbraid = wbraid; }
    UTM_FELDER.forEach(function (k) {
      var v = ausUrlGelesen[k] || alt[k];
      if (v) { out[k] = v; }
    });

    var fbp = cookie('_fbp');
    if (fbp) { out.fbp = fbp; }
    var fbc = cookie('_fbc');
    if (!fbc && fbclid) {
      // Metas Format, wenn das Pixel den Cookie (noch) nicht gesetzt hat.
      fbc = 'fb.1.' + (alt.ts || Date.now()) + '.' + fbclid;
    }
    if (fbc) { out.fbc = fbc; }

    // GA4-Client- und Session-ID (Bauplan kauf-nach-zahlung, K1): asynchron per
    // gtag('get', ...) geladen und hier nur aus dem Cache gelesen (gaIdsLaden
    // unten). Beim ersten Aufruf direkt nach Zustimmung kann der Cache noch leer
    // sein, das Feld entfaellt dann einfach.
    if (gaCache.clientId) { out.ga_client_id = gaCache.clientId; }
    if (gaCache.sessionId) { out.ga_session_id = gaCache.sessionId; }

    // consent allein sagt nichts aus, dann lieber gar nichts mitschicken.
    return (out.gclid || out.fbclid || out.gbraid || out.wbraid || out.fbp || out.fbc ||
            out.utm_source || out.utm_medium || out.utm_campaign ||
            out.ga_client_id || out.ga_session_id) ? out : null;
  }

  // ---- GA4 client_id/session_id (K1) ---------------------------------------

  var gaCache = { clientId: null, sessionId: null };

  function gaIdsLaden() {
    if (!zustimmung()) { return; }
    try {
      if (typeof window.gtag !== 'function' || !GA4_MEASUREMENT_ID) { return; }
      window.gtag('get', GA4_MEASUREMENT_ID, 'client_id', function (id) {
        if (id) { gaCache.clientId = String(id).slice(0, 512); }
      });
      window.gtag('get', GA4_MEASUREMENT_ID, 'session_id', function (id) {
        if (id) { gaCache.sessionId = String(id).slice(0, 512); }
      });
    } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
  }

  // ---- Pixel ---------------------------------------------------------------

  function pixelLaden() {
    if (geladen || !PIXEL_ID || testbetrieb()) { return; }
    geladen = true;
    try {
      /* eslint-disable */
      !function (f, b, e, v, n, t, s) {
        if (f.fbq) return; n = f.fbq = function () {
          n.callMethod ? n.callMethod.apply(n, arguments) : n.queue.push(arguments);
        };
        if (!f._fbq) f._fbq = n; n.push = n; n.loaded = !0; n.version = '2.0';
        n.queue = []; t = b.createElement(e); t.async = !0;
        t.src = v; s = b.getElementsByTagName(e)[0];
        s.parentNode.insertBefore(t, s);
      }(window, document, 'script', 'https://connect.facebook.net/en_US/fbevents.js');
      /* eslint-enable */

      // Kein vorsorgliches `consent revoke` vor dem Laden. Beide Aufrufstellen
      // rufen pixelLaden() nur mit erteilter Zustimmung; der Widerruf war Guertel
      // und Hosentraeger, und er hat das Pixel stillgelegt: Gemessen am
      // 08.09.2026 auf amanthosliving.com nahm fbevents.js den Widerruf aus der
      // Warteschlange, hielt danach an und liess `init`, `PageView` und das
      // nachgeschobene `grant` ungelesen liegen. Kein Ereignis, kein Cookie,
      // keine Meldung, obwohl `fbq` geladen war. Ein Widerruf kommt nur noch
      // ueber den Listener unten, wenn jemand die Zustimmung spaeter zurueckzieht.
      window.fbq('init', PIXEL_ID);
      window.fbq('track', 'PageView');
    } catch (e) { /* Werbe-Telemetrie bricht nie eine Seite */ }
  }

  var EREIGNISSE = {
    search_availability: function (d) {
      return ['Search', { content_category: d && d.location ? d.location : undefined }];
    },
    select_offer: function (d) {
      return ['ViewContent', { value: d && d.total_price, currency: (d && d.currency) || 'CHF' }];
    },
    begin_checkout: function (d) {
      var wert = (d && d.total_price) || 0;
      if (d && d.extras_total) { wert += d.extras_total; }
      return ['InitiateCheckout', { value: wert, currency: 'CHF' }];
    },
    // Kein Kauf-Ereignis mehr vor der Zahlung (Bauplan kauf-nach-zahlung, K1/K7):
    // eine bestaetigte, aber nie bezahlte Buchung ist kein Kauf. BookingCreated
    // ist ein reines Absichtssignal ohne Betrag, trackCustom statt track, weil
    // es kein Meta-Standardereignis ist.
    booking_confirmed: function (d) {
      return ['BookingCreated', {}, { custom: true }];
    },
    // Der Kauf zaehlt erst hier, mit dem bestaetigten Betrag (K7).
    payment_completed: function (d) {
      return ['Purchase', { value: d && d.total_price, currency: (d && d.currency) || 'CHF' }];
    }
  };

  function event(name, data, opts) {
    // Ohne Pixel oder ohne Zustimmung passiert nichts. Bewusst still.
    if (!PIXEL_ID || !zustimmung() || typeof window.fbq !== 'function') { return; }
    var bau = EREIGNISSE[name];
    if (!bau) { return; }  // alles nicht Gelistete bleibt bei uns
    try {
      var teile = bau(data || {});
      var params = teile[1] || {};
      var eventOpts = teile[2] || {};
      Object.keys(params).forEach(function (k) {
        if (params[k] === undefined || params[k] === null || params[k] === '') { delete params[k]; }
      });
      // Dedup-Klammer zur Server-Meldung (CAPI): dieselbe Buchungsnummer auf
      // beiden Seiten, sonst zaehlt Meta denselben Kauf zweimal (Bauplan
      // kauf-nach-zahlung, K5/K7). Haengt seit dem Plan an payment_completed,
      // nicht mehr an booking_confirmed.
      if (!(opts && opts.eventID) && name === 'payment_completed' && data && data.booking_id) {
        opts = { eventID: data.booking_id };
      }
      var methode = eventOpts.custom ? 'trackCustom' : 'track';
      if (opts && opts.eventID) {
        window.fbq(methode, teile[0], params, { eventID: String(opts.eventID) });
      } else {
        window.fbq(methode, teile[0], params);
      }
    } catch (e) { /* nie werfen */ }
  }

  // ---- Start ---------------------------------------------------------------

  window.amMeta = { event: event, tracking: tracking };

  try {
    speichern();
    // Der Pixel laedt NUR nach erteilter Einwilligung. Schon das Anfordern von
    // fbevents.js uebertraegt IP, User-Agent und Referrer an Meta - das darf erst
    // geschehen, wenn zugestimmt wurde, so sagt es auch das Banner zu.
    // Dieser Aufruf greift den Wiederkehrer mit gespeicherter Zustimmung ab;
    // consent.js meldet jeden spaeteren Wechsel an den Listener darunter, weil
    // meta.js mit defer laedt und damit NACH dem synchronen Erstlauf laeuft.
    if (zustimmung()) { pixelLaden(); gaIdsLaden(); }
    document.addEventListener('am:consent-change', function (ev) {
      var state = ev && ev.detail ? ev.detail.state : null;
      if (state === 'granted') {
        speichern();
        pixelLaden();
        gaIdsLaden();
        try { if (window.fbq) { window.fbq('consent', 'grant'); } } catch (e) {}
      } else {
        try { if (window.fbq) { window.fbq('consent', 'revoke'); } } catch (e) {}
        try { window.localStorage.removeItem(STORE_KEY); } catch (e) {}
        gaCache.clientId = null;
        gaCache.sessionId = null;
      }
    });
  } catch (e) { /* nie werfen */ }
})();
