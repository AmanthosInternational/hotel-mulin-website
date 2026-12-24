// ACHTUNG: index.html laedt NICHT diese Datei, sondern js/booking.min.js.
// Wer hier etwas aendert, muss die minifizierte Fassung neu bauen, sonst geht die
// Aenderung nie live. Zweimal passiert: beim v2-Backend und bei der Plausible-
// Anbindung, die dadurch vom 19. bis 20.08.2026 wirkungslos war.
//   npx esbuild js/booking.js --minify --target=es2017 --outfile=js/booking.min.js
// Danach den Cache-Bust in index.html hochziehen (?v=JJJJMMTT...).

/*
 * Hotel Mulin Internet Booking Engine (IBE)
 * Version 2.0: Kurtaxe (city tax) is shown and charged online (brutto pricing).
 * Version 1.0 (city tax collected at check-in) is preserved on the `main` branch.
 */
(function () {
'use strict';

var IBE_VERSION = '2.0';
var API_BASE = window.HOTELMULIN_API_BASE || 'https://amanthos-website-api.onrender.com';
var PROPERTY_ID = 'MUBRIG';
// Deep Link und Microdata (Bauplan fbl-ibe, Kontrakte K1, K1b, K2). Der Name und
// die Zeiten stehen genauso im JSON-LD des <head>. Die Route weist die Kurtaxe fuer
// MUBRIG getrennt aus (cityTax.included false), die Karte addiert sie: der
// Microdata-Preis ist Zimmer plus Kurtaxe, die Kurtaxe steht als einzige
// priceComponent. PROPERTY_ID ist zugleich die Hotel-ID des Feeds: aendert der
// Partner sie, aendert sich nur diese eine Konstante.
var PROPERTY_NAME = 'Hotel Mulin by Amanthos';
var MAX_GUESTS = 6;
var DEEPLINK_LANGS = ['de', 'en'];
var CHECKIN_TIME = 'T15:00:00';
var CHECKOUT_TIME = 'T11:00:00';
var deepLink = null;
var wieder = null;            // Auswahl und Angaben der letzten Zahlung (js/zahlung-angaben.js)
var lande = window.location.search;  // Adresse, aus der Suche und Kampagne kommen
// Zustaende aus dem Stresstest 17.12. (Befunde 7, 8, 9); hier oben, weil ein Deep Link
// die Suche schon waehrend des Ladens startet.
var offersLauf = { query: '', nr: 0, ctrl: null };
var buchungGesendet = false;
var angebotsAntwort = null;   // letzte Antwort von /api/offers, sie sagt, ob in der Seite bezahlt wird
var perTastatur = false;
var deepLinkPreselected = false;
var deepLinkOfferIndex = -1;
var deepLinkPriceChecked = false;
try { console.info('Hotel Mulin IBE v' + IBE_VERSION + ' (city tax shown separately)'); } catch (e) {}

// dataLayer helper for GTM conversion tracking
window.dataLayer = window.dataLayer || [];
// Plausible: dieselbe Event-Taxonomie wie GTM, aber ausschliesslich mit einer
// abschliessenden Merkmals-Whitelist. Keine IDs, keine Namen, keine E-Mail --
// booking_id, reservation_id, promo_code und error_message bleiben draussen.
function plausibleEvent(name, data) {
  try {
    window.plausible = window.plausible || function () {
      (window.plausible.q = window.plausible.q || []).push(arguments);
    };
    var props = {};
    ['location', 'nights', 'step'].forEach(function (k) {
      if (data && data[k] !== undefined) props[k] = data[k];
    });
    var opts = { props: props };
    // Kein Umsatz mehr im Browser, an keinem Ereignis (Bauplan kauf-nach-zahlung,
    // K1/K7): eine bestaetigte, aber nie bezahlte Buchung zaehlte hier bisher
    // schon als Erloes. Der bezahlte Betrag zaehlt jetzt ausschliesslich serverseitig,
    // erst nach der Zahlung, im Worker aus payment_conversions.py.
    window.plausible(name, opts);
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

// GA4 (eigene Property, Consent Mode v2 in js/consent.js). Wie bei Plausible gilt:
// abschliessende Merkmalsliste je Ereignis, keine Namen, keine E-Mail, keine
// Reisedaten, keine Gutscheincodes, keine Fehlertexte. Einzige zulaessige Kennung
// ist transaction_id. GA4 sendet nirgends einen Betrag, der Kauf zaehlt
// serverseitig (Bauplan kauf-nach-zahlung, K1/K7).
function ga4Event(event, data) {
  try {
    if (typeof window.gtag !== 'function') return;
    var d = data || {};
    var price = typeof d.total_price === 'number' ? d.total_price : 0;
    var currency = d.currency || 'CHF';

    switch (event) {
      // booking_source ist die Buchungsquelle aus dem Deep Link (K4) und steht nur
      // an diesen drei Ereignissen. Fehlt die Quelle, fehlt der Parameter.
      case 'search_availability':
        var pSearch = { location: d.location, guests: d.guests };
        if (d.source) pSearch.booking_source = d.source;
        window.gtag('event', 'search_availability', pSearch);
        break;
      case 'view_offers':
        var pList = { item_list_name: d.location, offer_count: d.offer_count };
        if (d.source) pList.booking_source = d.source;
        window.gtag('event', 'view_item_list', pList);
        break;
      case 'select_offer':
        window.gtag('event', 'select_item', {
          currency: currency,
          items: [{
            item_name: d.rate_name,
            item_category: d.unit_type,
            item_variant: d.category,
            price: price,
            quantity: 1
          }]
        });
        break;
      case 'begin_checkout':
        window.gtag('event', 'begin_checkout', {
          currency: currency,
          value: price + (typeof d.extras_total === 'number' ? d.extras_total : 0),
          items: [{ item_name: d.rate_name, quantity: 1 }]
        });
        break;
      case 'submit_booking':
        window.gtag('event', 'submit_booking', {
          location: d.location, rate_name: d.rate_name
        });
        break;
      case 'booking_confirmed':
        // Kein Kauf-Ereignis mehr hier (Bauplan kauf-nach-zahlung, K1/K7): eine
        // bestaetigte, aber unbezahlte Buchung ist kein Kauf. Eigener
        // Ereignisname, ohne Betrag; der Kauf zaehlt erst bei payment_completed.
        var pConfirmed = { transaction_id: d.booking_id };
        if (d.source) pConfirmed.booking_source = d.source;
        window.gtag('event', 'booking_confirmed', pConfirmed);
        break;
      // Deep-Link-Ereignisse (K4). Plausible sieht davon nur step, weil seine
      // Merkmals-Whitelist unveraendert bleibt.
      case 'deeplink_applied':
        var pApplied = { step: d.step };
        if (d.source) pApplied.booking_source = d.source;
        window.gtag('event', 'deeplink_applied', pApplied);
        break;
      case 'deeplink_price_mismatch':
        window.gtag('event', 'deeplink_price_mismatch', { step: d.step, delta: d.delta });
        break;
      case 'payment_initiated':
      case 'payment_completed':
      case 'booking_cancelled_no_payment':
        // GA4 bleibt hier ohne Betrag (Bauplan kauf-nach-zahlung, K7): der
        // bezahlte Betrag zaehlt serverseitig im Worker, nicht doppelt im Browser.
        window.gtag('event', event, { transaction_id: d.booking_id });
        break;
      case 'booking_error':
        // error_message bleibt draussen -- Freitext ist ein PII-Risiko.
        window.gtag('event', 'booking_error', { step: d.step });
        break;
      case 'promo_code_applied':
        window.gtag('event', 'promo_code_applied', {});
        break;
      default:
        break;
    }
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

// Rebuild-Waechter, am 30.08.2026 korrigiert. Die alte Fassung war wirkungslos.
// Sie legte `var GA4_BUILD_MARKER = { ga4Event: ga4Event }` an und nannte
// "grep ga4Event js/booking.min.js" einen belastbaren Beweis. Gebaut wird hier
// mit esbuild, nicht mit Terser:
//   npx esbuild js/booking.js --minify --target=es2017 --outfile=js/booking.min.js
// Am 10.09.2026 nachgemessen: esbuild reproduziert die eingecheckte Datei
// bytegleich (57603), Terser liefert 56556 und einen anderen Praeambel-Stil
// (!function statt (function). Die Terser-Angabe vom 30.08. stimmt nicht mehr.
// Terser wirft mit --compress jede ungenutzte Variable weg, also auch den Marker.
// Gemessen: "ga4Event" stand null Mal in booking.min.js. Der Waechter gegen die
// Falle, die die Plausible-Anbindung vom 19. bis 20.08.2026 wirkungslos liess,
// hat also selbst nicht funktioniert.
//
// Diese Fassung haelt, weil String-Literale in erreichbarem Code nicht
// wegoptimiert werden. Der Beweis fuer einen frischen Build lautet ab jetzt:
//   grep -c CW3DCIqSpuocEJzU_84C js/booking.min.js   muss 1 ergeben
// Die Kennung steht als Konstante in adsEvent() (Bauplan kauf-nach-zahlung, K1/K7:
// gesendet wird sie seither erst bei payment_completed, das String-Literal bleibt
// aber unverändert im Bundle, unabhaengig davon, wann adsEvent tatsaechlich sendet).

// Google Ads: eigene Kennung, eigener Transport, unabhaengig von GA4. Die
// Conversion haengt seit dem Bauplan kauf-nach-zahlung (K1/K7) an
// payment_completed statt an booking_confirmed: eine bestaetigte, aber nie
// bezahlte Buchung ist kein Kauf, 31 % der Buchungen storniert unbezahlt
// (Messung 18.08. bis 17.09.2026). Die Tag-Aktion hier bleibt sekundaer neben
// dem Klick-Conversion-Upload aus dem Worker (Segment 6 desselben Plans).
var ADS_CONVERSION_ID = 'AW-702540316';
var ADS_CONVERSION_LABEL = 'CW3DCIqSpuocEJzU_84C';

function adsEvent(name, data) {
  try {
    if (typeof window.gtag !== 'function') return;
    if (name !== 'payment_completed') return;
    var d = data || {};
    window.gtag('event', 'conversion', {
      send_to: ADS_CONVERSION_ID + '/' + ADS_CONVERSION_LABEL,
      value: d.total_price || 0,
      currency: d.currency || 'CHF',
      transaction_id: d.booking_id || '',
      // Googles optionaler Hotel-Parameter (K4). Reisedaten gehen bewusst NICHT
      // mit: die bestehende Regel "keine Reisedaten an GA4/Ads" bleibt.
      id: PROPERTY_ID
    });
  } catch (e) { /* Analytics darf die Buchungsstrecke nie brechen */ }
}

function gtmPush(event, data) {
  try { plausibleEvent(event, data); } catch (e) { /* nie die Buchung brechen */ }
  try { ga4Event(event, data); } catch (e) { /* nie die Buchung brechen */ }
  try { adsEvent(event, data); } catch (e) { /* nie die Buchung brechen */ }
  // dataLayer.push entfernt: gtag.js nutzt denselben dataLayer, ein {event:...}-Push
  // wuerde die Ereignisse ein zweites Mal ausloesen (GTM ist weg, der Transport tot).
  try { if (window.amMeta) window.amMeta.event(event, data); } catch (e) { /* nie die Buchung brechen */ }
}

var selectedOffer = null;
var currentOffers = [];
var searchParams = {};

// Apaleo rate plan code → IBE display mapping for MUBRIG (Hotel Mulin)
// Codes come from Apaleo /booking/offers (offer.ratePlanCode / ratePlanId).
// Mapping handles: category fallback (if Apaleo doesn't classify), friendly
// display name, and optional discount badge.
var RATE_PLAN_MAP = {
  'NONREFBB_IBE': {
    category: 'Non-Refundable',
    displayKey: 'booking.rateplan_nonrefbb_ibe',
    displayFallback: 'Direct Rate, Non-Refundable',
    discountBadgeKey: 'booking.rateplan_loyalty_badge',
    discountBadgeFallback: '11% Direct Booking Discount'
  },
  'STANDARDBB_IBE': {
    category: 'Refundable',
    displayKey: 'booking.rateplan_standardbb_ibe',
    displayFallback: 'Standard Rate, Free Cancellation',
    discountBadgeKey: 'booking.rateplan_loyalty_badge',
    discountBadgeFallback: '11% Direct Booking Discount'
  }
};

function getRatePlanMapping(offer) {
  var code = (offer.ratePlanCode || offer.ratePlanId || '').toString().toUpperCase();
  // Tolerate property-prefixed codes ("MUBRIG-NONREFBB_IBE") or extra suffixes
  var direct = RATE_PLAN_MAP[code];
  if (direct) return direct;
  for (var key in RATE_PLAN_MAP) {
    if (RATE_PLAN_MAP.hasOwnProperty(key) && code.indexOf(key) !== -1) return RATE_PLAN_MAP[key];
  }
  return null;
}

// Apaleo unit group name → IBE display name mapping.
// Apaleo returns the raw unit group name (varies per property setup); we
// override it client-side so the availability cards match the room names
// used on the rest of the website. `match` tests run case-insensitive
// against the trimmed Apaleo name; first hit wins, so put more specific
// patterns first.
var UNIT_GROUP_NAME_MAP = [
  { match: ['double room with balcony', 'doppelzimmer mit balkon', 'double balcony'], nameKey: 'rooms.name_dbrb', fallback: 'Double Room with Balcony' },
  { match: ['double room normal', 'double room', 'doppelzimmer'], nameKey: 'rooms.name_dbln', fallback: 'Double Room' },
  { match: ['galery suite', 'gallery suite', 'galerie suite', 'galerie zimmer', 'gallery room'], nameKey: 'rooms.name_glrs', fallback: 'Gallery Suite' },
  { match: ['family room 6', 'familienzimmer 6', 'familienzimmer (6)', 'family room'], nameKey: 'rooms.name_fam6', fallback: 'Family Room (6)' },
  { match: ['single room big', 'einzelzimmer gross'], nameKey: 'rooms.name_sglb', fallback: 'Single Room Big' },
  { match: ['single room normal', 'single room', 'einzelzimmer'], nameKey: 'rooms.name_sgln', fallback: 'Single Room' }
];

function getDisplayUnitGroupName(apaleoName) {
  var raw = (apaleoName || '').toString().trim().toLowerCase();
  if (!raw) return apaleoName || '';
  for (var i = 0; i < UNIT_GROUP_NAME_MAP.length; i++) {
    var entry = UNIT_GROUP_NAME_MAP[i];
    for (var j = 0; j < entry.match.length; j++) {
      if (raw.indexOf(entry.match[j]) !== -1) {
        var translated = window.t ? window.t(entry.nameKey) : entry.fallback;
        if (translated === entry.nameKey) translated = entry.fallback;
        return translated;
      }
    }
  }
  return apaleoName;
}

function normalizeOffer(offer) {
  if (!offer) return offer;
  var mapping = getRatePlanMapping(offer);
  if (offer.gast === true) {
    // Gaestepreis: steht beim nicht erstattbaren Preis, mit eigenem Namen und ohne das
    // Abzeichen eines anderen Plans.
    offer.category = 'Non-Refundable';
    offer._displayName = tFallback('booking.rateplan_gast', 'Gästepreis, nicht erstattbar');
    offer._discountBadge = '';
  } else if (mapping) {
    if (!offer.category) offer.category = mapping.category;
    offer._displayName = window.t ? window.t(mapping.displayKey) : mapping.displayFallback;
    if (offer._displayName === mapping.displayKey) offer._displayName = mapping.displayFallback;
    if (mapping.discountBadgeKey) {
      var badge = window.t ? window.t(mapping.discountBadgeKey) : mapping.discountBadgeFallback;
      if (badge === mapping.discountBadgeKey) badge = mapping.discountBadgeFallback;
      offer._discountBadge = badge;
    }
  } else if (!offer.category) {
    // Generic fallback when ratePlanCode is unknown
    var code2 = (offer.ratePlanCode || offer.ratePlanId || '').toString().toUpperCase();
    if (code2.indexOf('NONREF') !== -1) offer.category = 'Non-Refundable';
    else if (code2.indexOf('REF') !== -1 || code2.indexOf('STANDARD') !== -1) offer.category = 'Refundable';
  }
  offer._displayUnitGroupName = getDisplayUnitGroupName(offer.unitGroupName);
  return offer;
}

// Promo codes validated server-side
var PROMO_CODES = {};
var appliedPromo = null;

// ========== GAST-BAUSTEINE (Bauplan mulin-gaestecode, K4) ==========
// Bausteine aus js/gast-code.js. Alles hier ruht, solange die Angebotsantwort das Feld
// gast nicht traegt: dann bleibt die Maske, wie sie war, und jeder Code laeuft wie bisher.
// Ein Gaestecode geht nie in dataLayer, Plausible oder die Konsole.
var gastDienst = false;   // die letzte Angebotsantwort trug das Feld gast
var gastGezeichnet = '';  // Sprache, in der Hinweis und Kaestchen stehen
var gastAnfrage = 0;      // nur die Antwort auf die juengste Abfrage mit Code gilt

function gastBaustein() {
  try { return window.amGastcode || null; } catch (e) { return null; }
}

function gastSprache() { return (window.getLang && window.getLang()) || 'de'; }

function gastGemerkt() {
  var g = gastBaustein();
  try { return (g && g.felder().gastcode) || null; } catch (e) { return null; }
}

function gastVergessen() {
  var g = gastBaustein();
  try { if (g) g.suchzusatz(''); } catch (e) { /* nichts gemerkt */ }
}

function traegtGast(offers) {
  for (var i = 0; i < (offers || []).length; i++) {
    if (offers[i] && typeof offers[i].gast === 'boolean') return true;
  }
  return false;
}

// Die Codeform entscheidet den Weg, aber nur, solange der Dienst die Bausteine freigibt.
function gastWeg(code) {
  var g = gastBaustein();
  try { return !!(g && gastDienst && selectedOffer && g.form(code)); } catch (e) { return false; }
}

// Hinweis und Kaestchen ueber dem Buchen-Knopf; ein neues Kaestchen ist nie angekreuzt.
function gastZeichnen() {
  var mount = document.getElementById('gastMount');
  var g = gastBaustein();
  if (!mount) return;
  if (!g || !gastDienst) { mount.hidden = true; return; }
  try {
    var sprache = gastSprache();
    if (gastGezeichnet !== sprache) {
      g.hinweis(document.getElementById('gastHinweis'), sprache);
      g.kaestchen(document.getElementById('gastKaestchen'), sprache);
      gastGezeichnet = sprache;
    }
    mount.hidden = false;
  } catch (e) { mount.hidden = true; }
}

// Nach jeder Auswahl: steht der Gaestepreis, bleiben Code und Meldung sichtbar.
function gastAuswahl(input, msg) {
  gastZeichnen();
  var code = gastDienst && selectedOffer && selectedOffer.gast === true ? gastGemerkt() : null;
  if (!code) return;
  if (input) input.value = code;
  if (msg) {
    msg.textContent = gastBaustein().meldung('ok', gastSprache());
    msg.style.color = '#059669';
  }
}

function gastSteht() {
  for (var i = 0; i < currentOffers.length; i++) {
    if (currentOffers[i].gast === true) return true;
  }
  return false;
}

// Der Code gilt, aber diese Suche hat keinen Gaestepreis: dann stehen die Regeln der Geltung da.
function gastGeltung(sprache) {
  try {
    var T = window.amGastTexte;
    return T.text('geltungTitel', sprache) + ': ' + T.geltung(sprache).join(' ');
  } catch (e) { return ''; }
}

function suchQuery() {
  var teile = [];
  Object.keys(searchParams).forEach(function (k) {
    teile.push(encodeURIComponent(k) + '=' + encodeURIComponent(searchParams[k]));
  });
  return teile.join('&');
}

// Angebote der Antwort uebernehmen und die Auswahl halten: dasselbe Zimmer mit denselben
// Bedingungen. Der Gaestepreis ersetzt nur den nicht erstattbaren Preis, nie den flexiblen.
function gastUebernehmen(data) {
  var alt = selectedOffer, ziel = -1, gleich = -1, art = -1;
  currentOffers = (data.offers || []).map(normalizeOffer);
  if (!currentOffers.length) { fetchOffers(); return -1; }
  for (var i = 0; i < currentOffers.length; i++) {
    var o = currentOffers[i];
    if (o.unitGroupId !== alt.unitGroupId) continue;
    if (o.gast === true) {
      if (alt.category === 'Non-Refundable' && ziel < 0) ziel = i;
      continue;
    }
    if (o.ratePlanId === alt.ratePlanId) gleich = i;
    if (o.category === alt.category && art < 0) art = i;
  }
  if (ziel < 0) ziel = gleich >= 0 ? gleich : art;
  renderOffers({ offers: currentOffers, nights: data.nights || getBookingNights(), adults: searchParams.adults,
    arrival: searchParams.arrival, departure: searchParams.departure });
  selectedOffer = ziel >= 0 ? currentOffers[ziel] : null;
  if (deepLinkOfferIndex >= 0) deepLinkOfferIndex = ziel;
  offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
    card.classList.toggle('selected', parseInt(card.getAttribute('data-index')) === ziel);
  });
  if (!selectedOffer && guestForm) guestForm.style.display = 'none';
  return ziel;
}

// Der Code oeffnet keinen Rabatt auf der Seite, sondern einen eigenen Preis in der
// Angebotsantwort: also die Suche mit dem Code wiederholen und das Ergebnis zeigen.
function gastcodeEinloesen(code, msg) {
  var g = gastBaustein();
  var nr = ++gastAnfrage;
  var zuvor = gastGemerkt();  // ein frueher bestaetigter Code gilt weiter, wenn die Abfrage scheitert
  msg.textContent = tFallback('booking.promo_checking', 'Wird geprüft...');
  msg.style.color = 'var(--color-text-muted)';
  fetch(API_BASE + '/api/offers?' + suchQuery() + g.suchzusatz(code), { mode: 'cors' })
  .then(function (res) {
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return res.json();
  })
  .then(function (data) {
    if (nr !== gastAnfrage || !selectedOffer) return;
    var sprache = gastSprache();
    var gilt = data.gastcode === 'ok';
    var text = g.meldung(data.gastcode, sprache);
    if (!text) throw new Error('Antwort ohne Urteil zum Code');
    if (!gilt) gastVergessen();
    appliedPromo = null;
    angebotsAntwort = data;
    if (gastUebernehmen(data) < 0) return;
    var regeln = gilt && !gastSteht() ? gastGeltung(sprache) : '';
    msg.textContent = regeln || text;
    msg.style.color = !gilt ? 'var(--color-error)' : (regeln ? 'var(--color-text-muted)' : '#059669');
    updatePriceDisplay();
  })
  .catch(function () {
    if (nr !== gastAnfrage) return;
    try { g.suchzusatz(zuvor || ''); } catch (e) { /* nichts gemerkt */ }
    msg.textContent = tFallback('booking.error_connection', 'Verbindungsfehler. Bitte versuchen Sie es erneut.');
    msg.style.color = 'var(--color-error)';
  });
}

// Zusatz fuer den Buchungsbody: das Kaestchen, und der Code nur mit dem Gaestepreis,
// den er geoeffnet hat.
function gastFelder(payload) {
  var g = gastBaustein();
  if (!g || !gastDienst) return;
  try {
    var f = g.felder();
    if (typeof f.newsletter === 'boolean') payload.newsletter = f.newsletter;
    if (f.gastcode && selectedOffer && selectedOffer.gast === true) payload.gastcode = f.gastcode;
  } catch (e) { /* nie die Buchung brechen */ }
}

// Fehler der Buchung zum Gaestecode als Satz fuer den Gast, nie als Kennung.
function gastFehler(fehler) {
  var m = /^gastcode_([a-z]+)$/.exec(String(fehler || ''));
  if (!m) return '';
  var g = gastBaustein(), text = '';
  try { text = g ? (g.meldung(m[1], gastSprache()) || g.meldung('unbekannt', gastSprache())) : ''; } catch (e) { text = ''; }
  return text || tFallback('booking.error_booking_failed', 'Buchung fehlgeschlagen. Bitte versuchen Sie es erneut oder kontaktieren Sie uns.');
}

// Fehlertexte des Servers (Befund 12 Stresstest 17.12.): das Backend antwortet englisch.
// Bekannte Meldungen erscheinen uebersetzt, alles andere als allgemeine Meldung statt roh.
var SERVER_FEHLER = [
  { start: 'Too many requests', key: 'booking.error_too_many', fb: 'Zu viele Anfragen in kurzer Zeit. Bitte warten Sie einen Moment und versuchen Sie es erneut.' },
  { start: 'Online booking is not possible right now', key: 'booking.error_offline', fb: 'Eine Online-Buchung ist gerade nicht möglich. Bitte kontaktieren Sie uns unter mulin@amanthos.com.' },
  { start: 'This rate is not available for online booking', key: 'booking.error_rate_gone', fb: 'Dieser Preis ist online nicht mehr buchbar. Bitte suchen Sie erneut oder kontaktieren Sie uns unter mulin@amanthos.com.' },
  { start: 'Arrival date cannot be in the past', key: 'booking.error_past_arrival', fb: 'Das Anreisedatum liegt in der Vergangenheit. Bitte wählen Sie neue Daten.' },
  { start: 'Departure must be after arrival', key: 'booking.error_departure_order', fb: 'Die Abreise muss nach der Anreise liegen. Bitte wählen Sie neue Daten.' },
  { start: 'Invalid promo code', key: 'booking.promo_invalid', fb: 'Ungültiger Promo-Code.' }
];

function serverFehler(fehler) {
  var text = String(fehler || '');
  for (var i = 0; i < SERVER_FEHLER.length; i++) {
    if (text.indexOf(SERVER_FEHLER[i].start) === 0) return tFallback(SERVER_FEHLER[i].key, SERVER_FEHLER[i].fb);
  }
  return tFallback('booking.error_booking_failed', 'Buchung fehlgeschlagen. Bitte versuchen Sie es erneut oder kontaktieren Sie uns.');
}

// Upsell add-ons configuration
var UPSELL_ITEMS = [
  { id: 'wine_red', icon: '\uD83C\uDF77', nameKey: 'booking.upsell_wine_red', descKey: 'booking.upsell_wine_red_desc', nameFallback: 'Rotwein (Flasche)', descFallback: 'Ausgewählter Schweizer Rotwein', price: 49.90 },
  { id: 'wine_white', icon: '\uD83E\uDD42', nameKey: 'booking.upsell_wine_white', descKey: 'booking.upsell_wine_white_desc', nameFallback: 'Weisswein (Flasche)', descFallback: 'Frischer Schweizer Weisswein', price: 49.90 },
  { id: 'beer', icon: '\uD83C\uDF7A', nameKey: 'booking.upsell_beer', descKey: 'booking.upsell_beer_desc', nameFallback: 'Bier (regional)', descFallback: 'Regionales Bier aus der Region', price: 6.90 },
  { id: 'roses_champagne', icon: '\uD83C\uDF39', nameKey: 'booking.upsell_roses_champagne', descKey: 'booking.upsell_roses_champagne_desc', nameFallback: 'Rosen & Champagner', descFallback: 'Rosenstrauss mit Champagner, bereit im Zimmer', price: 99.90 },
  { id: 'dog', icon: '\uD83D\uDC15', nameKey: 'booking.upsell_dog', descKey: 'booking.upsell_dog_desc', nameFallback: 'Hund', descFallback: 'Pro Nacht: Hundebett & Näpfe stehen bereit', price: 25, perDay: true },
  { id: 'towels', icon: '\uD83D\uDEC1', nameKey: 'booking.upsell_towels', descKey: 'booking.upsell_towels_desc', nameFallback: 'Extra Handtücher', descFallback: 'Pro Nacht / Stück', price: 5, perDay: true },
  { id: 'blankets', icon: '\uD83D\uDECF\uFE0F', nameKey: 'booking.upsell_blankets', descKey: 'booking.upsell_blankets_desc', nameFallback: 'Extra Decke & Kissen', descFallback: 'Pro Nacht / Stück', price: 10, perDay: true }
];
var selectedUpsells = {};

// Currency rounding: all CHF amounts go through this to avoid floating-point drift
function roundCHF(n) { return Math.round(n * 100) / 100; }

// City tax (Kurtaxe). The backend returns Apaleo's city tax for the searched
// adults only; scale it to all persons (incl. children) since every person pays
// the same per-night rate. Charged on top of the room, never discounted.
function getOfferCityTax(offer) {
  // Only a city tax the route marks as included in the rate is never added on top;
  // for MUBRIG the route reports it separately (included false).
  if (!offer || !offer.cityTax || !offer.cityTax.amount || offer.cityTax.included) return 0;
  var base = offer.cityTax.amount;
  var adults = parseInt(searchParams.adults) || 1;
  var children = parseInt(searchParams.children) || 0;
  if (adults <= 0) return roundCHF(base);
  return roundCHF(base * (adults + children) / adults);
}
function getCityTaxTotal() { return getOfferCityTax(selectedOffer); }

var searchBtn = document.getElementById('bookingSearchBtn');
var bookingSection = document.getElementById('booking');
var offersGrid = document.getElementById('offersGrid');
var offersLoading = document.getElementById('offersLoading');
var guestForm = document.getElementById('guestForm');
var confirmBtn = document.getElementById('confirmBookingBtn');
var cancelBtn = document.getElementById('cancelBookingBtn');
var bookingStatus = document.getElementById('bookingStatus');

// ========== CUSTOM CALENDAR ==========
var checkinEl = document.getElementById('bb-checkin');
var checkoutEl = document.getElementById('bb-checkout');
var nightsBadge = document.getElementById('nightsBadge');
var daterangeWrap = document.getElementById('daterangeWrap');
var daterangeLabel = document.getElementById('daterangeLabel');

function pad(n) { return n < 10 ? '0' + n : '' + n; }
function toISO(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
function epoch(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

function getLocaleTag() {
  var lang = (window.getLang && window.getLang()) || 'de';
  return lang === 'en' ? 'en-GB' : 'de-CH';
}
function getMonthFull(idx) {
  return new Date(2000, idx, 1).toLocaleString(getLocaleTag(), { month: 'long' });
}
function getMonthShort(idx) {
  return new Date(2000, idx, 1).toLocaleString(getLocaleTag(), { month: 'short' }).replace('.', '');
}
function getDaysHead() {
  // Mon..Sun (week starts on Monday)
  var out = [];
  for (var i = 1; i <= 7; i++) {
    var d = new Date(2024, 0, i); // 2024-01-01 was a Monday
    out.push(d.toLocaleString(getLocaleTag(), { weekday: 'short' }).replace('.', ''));
  }
  return out;
}
function getDayName(jsDayIdx) {
  // jsDayIdx: 0=Sunday..6=Saturday
  var ref = new Date(2024, 0, 7 + jsDayIdx); // 2024-01-07 was Sunday → idx 0
  return ref.toLocaleString(getLocaleTag(), { weekday: 'short' }).replace('.', '');
}

// Ergebniskopf wie das Suchfeld ("Fr, 15. Jan  →  So, 17. Jan") statt roh im ISO-Format (V5).
function summaryDates(arrival, departure) {
  var a = new Date(arrival + 'T00:00:00');
  var b = new Date(departure + 'T00:00:00');
  if (isNaN(a.getTime()) || isNaN(b.getTime())) return arrival + '  \u2192  ' + departure;
  return fmtDate(a) + '  \u2192  ' + fmtDate(b);
}

function fmtDate(d) {
  var lang = (window.getLang && window.getLang()) || 'de';
  if (lang === 'en') {
    return getDayName(d.getDay()) + ', ' + getMonthShort(d.getMonth()) + ' ' + d.getDate();
  }
  return getDayName(d.getDay()) + ', ' + d.getDate() + '. ' + getMonthShort(d.getMonth());
}

document.addEventListener('languageChanged', function () {
  try {
    if (typeof updateGuestsLabel === 'function' && document.getElementById('guestsLabel')) {
      updateGuestsLabel();
    }
    if (cal && cal.el) {
      var head = cal.el.querySelector('.cal-head');
      if (head) head.innerHTML = getDaysHead().map(function (d) { return '<span>' + d + '</span>'; }).join('');
      cal.el.querySelectorAll('[data-i18n]').forEach(function (el) {
        var key = el.getAttribute('data-i18n');
        var v = window.t ? window.t(key) : null;
        if (v && v !== key) el.textContent = v;
      });
      cal.el.querySelectorAll('[data-i18n-aria]').forEach(function (el) {
        var key = el.getAttribute('data-i18n-aria');
        var v = window.t ? window.t(key) : null;
        if (v && v !== key) el.setAttribute('aria-label', v);
      });
      renderCal();
    }
    if (currentOffers && currentOffers.length) {
      currentOffers = currentOffers.map(normalizeOffer);
      if (offersGrid && offersGrid.querySelectorAll('.offer-card').length) {
        renderOffers({ offers: currentOffers, nights: getBookingNights(), adults: searchParams.adults, arrival: searchParams.arrival, departure: searchParams.departure });
      }
    }
    if (selectedOffer) { gastZeichnen(); renderUpsells(); }
    if (typeof syncInputs === 'function') syncInputs();
  } catch (e) {}
});

var cal = {
  checkin: null, checkout: null,
  selecting: null,
  month: new Date().getMonth(),
  year: new Date().getFullYear(),
  hoverDate: null,
  el: null
};

function tFallback(key, fb) {
  if (!window.t) return fb;
  var v = window.t(key);
  return (v && v !== key) ? v : fb;
}

function buildCalendar() {
  var div = document.createElement('div');
  div.id = 'calDropdown';
  div.className = 'cal-dropdown';
  div.innerHTML =
    '<div class="cal-picks">' +
      '<button class="cal-pick" data-pick="tonight" data-i18n="booking.cal_pick_tonight">' + tFallback('booking.cal_pick_tonight', 'Heute Nacht') + '</button>' +
      '<button class="cal-pick" data-pick="weekend" data-i18n="booking.cal_pick_weekend">' + tFallback('booking.cal_pick_weekend', 'Dieses WE') + '</button>' +
      '<button class="cal-pick" data-pick="next-weekend" data-i18n="booking.cal_pick_next_weekend">' + tFallback('booking.cal_pick_next_weekend', 'Nächstes WE') + '</button>' +
      '<button class="cal-pick" data-pick="week" data-i18n="booking.cal_pick_week">' + tFallback('booking.cal_pick_week', '1 Woche') + '</button>' +
    '</div>' +
    '<div class="cal-nav">' +
      '<button class="cal-nav-btn cal-prev" data-i18n-aria="booking.cal_prev_month" aria-label="' + tFallback('booking.cal_prev_month', 'Vorheriger Monat') + '">\u2039</button>' +
      '<span class="cal-title"></span>' +
      '<button class="cal-nav-btn cal-next" data-i18n-aria="booking.cal_next_month" aria-label="' + tFallback('booking.cal_next_month', 'Nächster Monat') + '">\u203A</button>' +
    '</div>' +
    '<div class="cal-head">' + getDaysHead().map(function (d) { return '<span>' + d + '</span>'; }).join('') + '</div>' +
    '<div class="cal-body"></div>' +
    '<div class="cal-foot"><span class="cal-info"></span></div>';
  document.body.appendChild(div);
  cal.el = div;

  div.querySelector('.cal-prev').addEventListener('click', function (e) {
    e.stopPropagation();
    cal.month--;
    if (cal.month < 0) { cal.month = 11; cal.year--; }
    renderCal();
  });
  div.querySelector('.cal-next').addEventListener('click', function (e) {
    e.stopPropagation();
    cal.month++;
    if (cal.month > 11) { cal.month = 0; cal.year++; }
    renderCal();
  });

  div.querySelectorAll('.cal-pick').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.stopPropagation();
      quickPick(this.dataset.pick);
    });
  });

  div.querySelector('.cal-body').addEventListener('click', function (e) {
    var btn = e.target.closest('button.cal-day');
    if (!btn || btn.classList.contains('disabled') || btn.classList.contains('empty')) return;
    e.preventDefault();
    e.stopPropagation();
    var d = parseInt(btn.dataset.day);
    pickDate(new Date(cal.year, cal.month, d, 12, 0, 0));
  });

  div.querySelector('.cal-body').addEventListener('mouseover', function (e) {
    var btn = e.target.closest('button.cal-day');
    if (!btn || btn.classList.contains('disabled') || btn.classList.contains('empty')) return;
    if (cal.selecting !== 'checkout') return;
    var d = parseInt(btn.dataset.day);
    var hDate = new Date(cal.year, cal.month, d, 12, 0, 0);
    if (cal.checkin && epoch(hDate) <= epoch(cal.checkin)) return;
    if (cal.hoverDate && epoch(cal.hoverDate) === epoch(hDate)) return;
    cal.hoverDate = hDate;
    updateRangeHighlight();
  });
  div.querySelector('.cal-body').addEventListener('mouseleave', function () {
    if (cal.hoverDate) {
      cal.hoverDate = null;
      updateRangeHighlight();
    }
  });

  document.addEventListener('click', function (e) {
    if (!cal.el || !cal.el.classList.contains('open')) return;
    if (cal.el.contains(e.target)) return;
    if (daterangeWrap && (e.target === daterangeWrap || daterangeWrap.contains(e.target))) return;
    closeCal();
  });

  window.addEventListener('scroll', function () {
    if (cal.el && cal.el.classList.contains('open') && cal.selecting) positionCal(cal.selecting);
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (cal.el && cal.el.classList.contains('open') && cal.selecting) positionCal(cal.selecting);
  });
}

function positionCal(mode) {
  if (!cal.el) return;
  var wrap = daterangeWrap;
  if (!wrap) return;
  var rect = wrap.getBoundingClientRect();
  var calW = 320;
  var calH = cal.el.offsetHeight || 400;
  // Center under the dates field
  var left = rect.left + (rect.width / 2) - (calW / 2);
  var top = rect.bottom + 10;
  // Keep within viewport
  if (left + calW > window.innerWidth - 16) left = window.innerWidth - calW - 16;
  if (left < 16) left = 16;
  if (top + calH > window.innerHeight - 16) top = rect.top - calH - 10;
  cal.el.style.left = left + 'px';
  cal.el.style.top = top + 'px';
}

function openCal(mode) {
  if (!cal.el) buildCalendar();
  cal.selecting = mode;
  var ref = mode === 'checkin' ? cal.checkin : (cal.checkout || cal.checkin);
  if (ref) { cal.month = ref.getMonth(); cal.year = ref.getFullYear(); }
  renderCal();
  positionCal(mode);
  cal.el.classList.add('open');
  if (daterangeWrap) daterangeWrap.setAttribute('aria-expanded', 'true');
  if (perTastatur) {
    fokusNachEinblenden(cal.el, function () {
      return cal.el.querySelector('.cal-day.selected:not(.disabled)') || cal.el.querySelector('.cal-day[data-day]:not(.disabled)');
    });
  }
}

function closeCal() {
  var fokusDrin = cal.el && cal.el.contains(document.activeElement);
  if (cal.el) cal.el.classList.remove('open');
  cal.hoverDate = null;
  if (daterangeWrap) daterangeWrap.setAttribute('aria-expanded', 'false');
  if (fokusDrin && daterangeWrap) daterangeWrap.focus();
}

function tagLabel(date) {
  try {
    return date.toLocaleDateString(getLocaleTag(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  } catch (e) {
    return fmtDate(date);
  }
}

function pickDate(date) {
  var today = new Date(); today.setHours(0, 0, 0, 0);
  if (date < today) return;

  if (cal.selecting === 'checkin') {
    // Set check-in, clear checkout if it's before the new checkin
    cal.checkin = date;
    if (cal.checkout && epoch(cal.checkout) <= epoch(date)) cal.checkout = null;
    cal.selecting = 'checkout';
    syncInputs();
    renderCal();
  } else {
    // Checkout mode
    if (!cal.checkin || epoch(date) <= epoch(cal.checkin)) {
      // Clicked on or before checkin → treat as new checkin
      cal.checkin = date;
      cal.checkout = null;
      cal.selecting = 'checkout';
      syncInputs();
      renderCal();
    } else {
      // Valid checkout date → set it and close
      cal.checkout = date;
      syncInputs();
      closeCal();
    }
  }
}

function quickPick(type) {
  var today = new Date(); today.setHours(12, 0, 0, 0);
  var dow = today.getDay();
  if (type === 'tonight') {
    cal.checkin = new Date(today);
    cal.checkout = new Date(today.getTime() + 86400000);
  } else if (type === 'weekend') {
    var d2f = (5 - dow + 7) % 7;
    if (d2f === 0 && dow === 5) d2f = 0; else if (d2f === 0) d2f = 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 2 * 86400000);
  } else if (type === 'next-weekend') {
    var d2f = (5 - dow + 7) % 7; if (d2f <= 0) d2f += 7; d2f += 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 2 * 86400000);
  } else if (type === 'week') {
    var d2f = (5 - dow + 7) % 7; if (d2f < 2) d2f += 7;
    var fri = new Date(today); fri.setDate(today.getDate() + d2f);
    cal.checkin = fri;
    cal.checkout = new Date(fri.getTime() + 7 * 86400000);
  }
  syncInputs();
  closeCal();
}

function renderCal() {
  if (!cal.el) return;
  cal.el.querySelector('.cal-title').textContent = getMonthFull(cal.month) + ' ' + cal.year;
  var infoKey = cal.selecting === 'checkin' ? 'booking.calendar_select_checkin' : 'booking.calendar_select_checkout';
  var infoFallback = cal.selecting === 'checkin' ? 'Anreisedatum wählen' : 'Abreisedatum wählen';
  cal.el.querySelector('.cal-info').textContent = window.t ? window.t(infoKey) : infoFallback;

  var first = new Date(cal.year, cal.month, 1);
  var daysInMonth = new Date(cal.year, cal.month + 1, 0).getDate();
  var startDow = (first.getDay() + 6) % 7;
  var today = new Date(); today.setHours(0, 0, 0, 0);

  var html = '';
  for (var i = 0; i < startDow; i++) html += '<span class="cal-day empty"></span>';

  for (var d = 1; d <= daysInMonth; d++) {
    var date = new Date(cal.year, cal.month, d, 12, 0, 0);
    var t = epoch(date);
    var cls = 'cal-day';
    // Only truly disable past dates, everything else is clickable
    if (date < today) {
      cls += ' disabled';
    }
    if (d === today.getDate() && cal.month === today.getMonth() && cal.year === today.getFullYear()) cls += ' today';
    if (cal.checkin && t === epoch(cal.checkin)) cls += ' selected';
    if (cal.checkout && t === epoch(cal.checkout)) cls += ' selected';
    var rangeEnd = cal.checkout || cal.hoverDate;
    if (cal.checkin && rangeEnd && t > epoch(cal.checkin) && t < epoch(rangeEnd)) cls += ' in-range';
    // Vorleser hoeren das volle Datum statt nur "15" (Befund 9).
    var attr = ' aria-label="' + escapeHtml(tagLabel(date)) + '"';
    if (cls.indexOf('disabled') !== -1) attr += ' aria-disabled="true" tabindex="-1"';
    if (cls.indexOf('selected') !== -1) attr += ' aria-pressed="true"';
    html += '<button type="button" class="' + cls + '" data-day="' + d + '"' + attr + '>' + d + '</button>';
  }
  var fokusTag = (document.activeElement && cal.el.contains(document.activeElement) && document.activeElement.dataset)
    ? document.activeElement.dataset.day : null;
  cal.el.querySelector('.cal-body').innerHTML = html;
  if (fokusTag) {
    var wieder = cal.el.querySelector('.cal-day[data-day="' + fokusTag + '"]');
    if (wieder) wieder.focus();
  }

  var prevBtn = cal.el.querySelector('.cal-prev');
  var now = new Date();
  prevBtn.style.opacity = (cal.year === now.getFullYear() && cal.month === now.getMonth()) ? '.2' : '';
  prevBtn.style.pointerEvents = (cal.year === now.getFullYear() && cal.month === now.getMonth()) ? 'none' : '';
}

function updateRangeHighlight() {
  if (!cal.el) return;
  var days = cal.el.querySelectorAll('.cal-day[data-day]');
  var rangeEnd = cal.checkout || cal.hoverDate;
  for (var i = 0; i < days.length; i++) {
    var d = parseInt(days[i].dataset.day);
    var t = epoch(new Date(cal.year, cal.month, d, 12, 0, 0));
    if (cal.checkin && rangeEnd && t > epoch(cal.checkin) && t < epoch(rangeEnd)) {
      days[i].classList.add('in-range');
    } else {
      days[i].classList.remove('in-range');
    }
  }
}

function syncInputs() {
  if (checkinEl) {
    checkinEl.dataset.date = cal.checkin ? toISO(cal.checkin) : '';
  }
  if (checkoutEl) {
    checkoutEl.dataset.date = cal.checkout ? toISO(cal.checkout) : '';
  }
  if (daterangeLabel) {
    if (cal.checkin && cal.checkout) {
      daterangeLabel.textContent = fmtDate(cal.checkin) + '  \u2192  ' + fmtDate(cal.checkout);
      daterangeLabel.classList.add('has-value');
    } else if (cal.checkin) {
      daterangeLabel.textContent = fmtDate(cal.checkin) + '  \u2192  ...';
      daterangeLabel.classList.add('has-value');
    } else {
      daterangeLabel.textContent = window.t ? window.t('booking_bar.set_dates') : 'Reisedaten festlegen';
      daterangeLabel.classList.remove('has-value');
    }
  }
  updateNightsBadge();
}

function updateNightsBadge() {
  if (!nightsBadge) return;
  if (cal.checkin && cal.checkout) {
    var nights = Math.round((epoch(cal.checkout) - epoch(cal.checkin)) / 86400000);
    if (nights > 0) {
      var nightLbl = nights === 1
        ? tFallback('booking.night', 'Nacht')
        : tFallback('booking.nights', 'Nächte');
      nightsBadge.textContent = nights + ' ' + nightLbl;
      nightsBadge.classList.add('visible');
      return;
    }
  }
  nightsBadge.classList.remove('visible');
}

// Attach date range click handler
if (daterangeWrap) {
  daterangeWrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (guestsDropdown && guestsDropdown.classList.contains('open')) guestsDropdown.classList.remove('open');
    if (cal.el && cal.el.classList.contains('open')) {
      closeCal();
      return;
    }
    // If only checkin is set, continue with checkout; otherwise start fresh with checkin
    var mode = (cal.checkin && !cal.checkout) ? 'checkout' : 'checkin';
    // If both dates are already set, reset and start fresh
    if (cal.checkin && cal.checkout) {
      cal.checkin = null;
      cal.checkout = null;
      syncInputs();
      mode = 'checkin';
    }
    openCal(mode);
  });
}

// No smart defaults: start clean like hotelmulin.ch
buildCalendar();

// Tastatur und Vorleser (Befund 9 Stresstest 17.12.): Datum und Gaeste sind div ohne
// Fokus. Als Knopf ausgezeichnet, mit Enter oder Leertaste zu oeffnen; der Fokus geht in
// die Auswahl, Escape schliesst sie und bringt ihn zurueck aufs Feld.

function alsKnopf(el) {
  if (!el) return;
  el.setAttribute('role', 'button');
  el.setAttribute('tabindex', '0');
  el.setAttribute('aria-haspopup', 'dialog');
  el.setAttribute('aria-expanded', 'false');
  el.addEventListener('keydown', function (e) {
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
    e.preventDefault();
    perTastatur = true;
    try { el.click(); } finally { perTastatur = false; }
  });
}

// Die Auswahl blendet ueber visibility ein; solange sie unsichtbar ist, nimmt sie keinen
// Fokus an. Darum nach dem Einblenden noch zweimal versuchen.
function fokusNachEinblenden(box, finde) {
  var versuch = function () {
    if (!box || !box.classList.contains('open')) return true;
    var ziel = finde();
    if (!ziel) return true;
    ziel.focus();
    return document.activeElement === ziel;
  };
  if (versuch()) return;
  setTimeout(function () { if (!versuch()) setTimeout(versuch, 250); }, 60);
}

document.addEventListener('keydown', function (e) {
  if (e.key !== 'Escape' && e.key !== 'Esc') return;
  if (cal.el && cal.el.classList.contains('open')) closeCal();
  if (typeof closeGuestsDropdown === 'function') closeGuestsDropdown();
});

// ========== GUESTS DROPDOWN (Adults + Children) ==========
var guestsWrap = document.getElementById('guestsWrap');
var guestsLabel = document.getElementById('guestsLabel');
var guestInput = document.getElementById('bb-guests');
var childInput = document.getElementById('bb-children');
var guestsDropdown = null;

function buildGuestsDropdown() {
  var div = document.createElement('div');
  div.id = 'guestsDropdown';
  div.className = 'guests-dropdown';
  div.innerHTML =
    '<div class="guests-row">' +
      '<span class="guests-row-label" data-i18n="booking_bar.adults">Erwachsene</span>' +
      '<div class="guests-stepper">' +
        '<button type="button" class="guests-step" id="adultMinus" aria-label="Weniger">\u2212</button>' +
        '<span class="guests-count" id="adultCount">2</span>' +
        '<button type="button" class="guests-step" id="adultPlus" aria-label="Mehr">+</button>' +
      '</div>' +
    '</div>' +
    '<div class="guests-row">' +
      '<span class="guests-row-label" data-i18n="booking_bar.children">Kinder</span>' +
      '<div class="guests-stepper">' +
        '<button type="button" class="guests-step" id="childMinus" aria-label="Weniger">\u2212</button>' +
        '<span class="guests-count" id="childCount">0</span>' +
        '<button type="button" class="guests-step" id="childPlus" aria-label="Mehr">+</button>' +
      '</div>' +
    '</div>';
  document.body.appendChild(div);
  guestsDropdown = div;

  // Apply translations to dropdown labels if loaded
  div.querySelectorAll('[data-i18n]').forEach(function (el) {
    var key = el.getAttribute('data-i18n');
    var val = window.t ? window.t(key) : null;
    if (val && val !== key) el.textContent = val;
  });

  // Update on language change
  document.addEventListener('languageChanged', function () {
    if (!guestsDropdown) return;
    guestsDropdown.querySelectorAll('[data-i18n]').forEach(function (el) {
      var key = el.getAttribute('data-i18n');
      var val = window.t ? window.t(key) : null;
      if (val && val !== key) el.textContent = val;
    });
    updateGuestsLabel();
  });

  div.querySelector('#adultMinus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('adults', -1); });
  div.querySelector('#adultPlus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('adults', 1); });
  div.querySelector('#childMinus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('children', -1); });
  div.querySelector('#childPlus').addEventListener('click', function (e) { e.stopPropagation(); updateGuestCount('children', 1); });

  document.addEventListener('click', function (e) {
    if (!guestsDropdown || !guestsDropdown.classList.contains('open')) return;
    if (guestsDropdown.contains(e.target)) return;
    if (guestsWrap && (e.target === guestsWrap || guestsWrap.contains(e.target))) return;
    closeGuestsDropdown();
  });

  window.addEventListener('scroll', function () {
    if (guestsDropdown && guestsDropdown.classList.contains('open')) positionGuestsDropdown();
  }, { passive: true });
  window.addEventListener('resize', function () {
    if (guestsDropdown && guestsDropdown.classList.contains('open')) positionGuestsDropdown();
  });
}

// MUBRIG (Hotel Mulin): hoechste Belegung = 6 (Family Room 6, 1-6).
// Immer mind. 1 Erwachsener; Kinder = Max - Erwachsene; Total <= Max.
function updateGuestCount(type, dir) {
  var MAX = MAX_GUESTS;
  var adults = parseInt(guestInput.value) || 1;
  var children = parseInt(childInput.value) || 0;
  if (type === 'adults') {
    var na = Math.max(1, Math.min(MAX, adults + dir));
    if (na + children > MAX) na = Math.max(1, MAX - children);
    guestInput.value = na;
    var el = document.getElementById('adultCount');
    if (el) el.textContent = na;
  } else {
    var nc = Math.max(0, Math.min(MAX - adults, children + dir));
    childInput.value = nc;
    var el = document.getElementById('childCount');
    if (el) el.textContent = nc;
  }
  updateGuestsLabel();
}

function updateGuestsLabel() {
  if (!guestsLabel) return;
  var adults = parseInt(guestInput.value) || 1;
  var children = parseInt(childInput.value) || 0;
  var label = adults + ' ' + (adults === 1 ? (window.t ? window.t('booking.adult_singular') : 'Erwachsener') : (window.t ? window.t('booking.adults_plural') : 'Erwachsene'));
  if (children > 0) {
    label += ', ' + children + ' ' + (children === 1 ? (window.t ? window.t('booking.child_singular') : 'Kind') : (window.t ? window.t('booking.children_plural') : 'Kinder'));
  }
  guestsLabel.textContent = label;
  guestsLabel.classList.add('has-value');
}

function positionGuestsDropdown() {
  if (!guestsDropdown || !guestsWrap) return;
  var rect = guestsWrap.getBoundingClientRect();
  var ddW = 260;
  var left = rect.left + (rect.width / 2) - (ddW / 2);
  var top = rect.bottom + 10;
  if (left + ddW > window.innerWidth - 16) left = window.innerWidth - ddW - 16;
  if (left < 16) left = 16;
  if (top + guestsDropdown.offsetHeight > window.innerHeight - 16) top = rect.top - guestsDropdown.offsetHeight - 10;
  guestsDropdown.style.left = left + 'px';
  guestsDropdown.style.top = top + 'px';
}

function openGuestsDropdown() {
  // Beim ersten Oeffnen die Zaehler aus den Feldern uebernehmen, sonst steht dort
  // 2/0, waehrend die Suche mit den Werten eines Deep Links laeuft.
  if (!guestsDropdown) { buildGuestsDropdown(); syncGuestCounts(); }
  positionGuestsDropdown();
  guestsDropdown.classList.add('open');
  if (guestsWrap) guestsWrap.setAttribute('aria-expanded', 'true');
  if (perTastatur) {
    fokusNachEinblenden(guestsDropdown, function () { return guestsDropdown.querySelector('button'); });
  }
}

function closeGuestsDropdown() {
  var fokusDrin = guestsDropdown && guestsDropdown.contains(document.activeElement);
  if (guestsDropdown) guestsDropdown.classList.remove('open');
  if (guestsWrap) guestsWrap.setAttribute('aria-expanded', 'false');
  if (fokusDrin && guestsWrap) guestsWrap.focus();
}

alsKnopf(daterangeWrap);
alsKnopf(guestsWrap);

if (guestsWrap) {
  guestsWrap.addEventListener('click', function (e) {
    e.stopPropagation();
    if (cal.el && cal.el.classList.contains('open')) closeCal();
    if (guestsDropdown && guestsDropdown.classList.contains('open')) {
      closeGuestsDropdown();
    } else {
      openGuestsDropdown();
    }
  });
}


function showValidation(el, msg) {
  if (!el) return;
  var existing = el.parentElement.querySelector('.validation-msg');
  if (existing) existing.remove();
  var span = document.createElement('span');
  span.className = 'validation-msg';
  span.textContent = msg;
  span.style.cssText = 'color:var(--color-error);font-size:.78rem;font-weight:500;margin-top:.25rem;display:block;';
  span.setAttribute('role', 'alert');
  el.parentElement.appendChild(span);
  el.style.borderColor = 'var(--color-error)';
  el.focus();
  el.addEventListener('input', function handler() {
    el.style.borderColor = '';
    var m = el.parentElement.querySelector('.validation-msg');
    if (m) m.remove();
    el.removeEventListener('input', handler);
  });
}

// Wake backend on idle
function wakeBackend() {
  fetch(API_BASE + '/health', { mode: 'no-cors' }).catch(function () {});
}
if ('requestIdleCallback' in window) {
  requestIdleCallback(wakeBackend);
} else {
  setTimeout(wakeBackend, 3000);
}

// Inline validation on blur
['guest-first', 'guest-last', 'guest-email'].forEach(function (id) {
  var field = document.getElementById(id);
  if (!field) return;
  field.addEventListener('blur', function () {
    var val = this.value.trim();
    var existing = this.parentElement.querySelector('.validation-msg');
    if (existing) existing.remove();
    this.style.borderColor = '';
    if (!val) {
      showValidation(this, window.t ? window.t('booking.validation_required') : 'Dieses Feld ist erforderlich.');
    } else if (id === 'guest-email' && !isValidEmail(val)) {
      showValidation(this, window.t ? window.t('booking.validation_valid_email') : 'Bitte geben Sie eine gültige E-Mail-Adresse ein.');
    } else {
      this.style.borderColor = 'var(--color-success)';
    }
  });
});

// Promo code
var applyPromoBtn = document.getElementById('applyPromoBtn');
if (applyPromoBtn) {
  applyPromoBtn.addEventListener('click', applyPromoCode);
}
var promoInput = document.getElementById('promoCodeInput');
if (promoInput) {
  promoInput.addEventListener('keydown', function (e) {
    if (e.key === 'Enter') { e.preventDefault(); applyPromoCode(); }
  });
}

// Search button
if (searchBtn) {
  searchBtn.addEventListener('click', function () {
    var checkin = document.getElementById('bb-checkin');
    var checkout = document.getElementById('bb-checkout');
    var guests = document.getElementById('bb-guests');
    var childrenEl = document.getElementById('bb-children');
    var checkinVal = checkin ? (checkin.dataset.date || '') : '';
    var checkoutVal = checkout ? (checkout.dataset.date || '') : '';
    var guestsVal = guests ? guests.value : '2';
    var childrenVal = childrenEl ? childrenEl.value : '0';

    if (!checkinVal || !checkoutVal) {
      // Open calendar to let user pick dates
      if (daterangeWrap) daterangeWrap.click();
      return;
    }
    if (checkoutVal <= checkinVal) {
      cal.checkin = null; cal.checkout = null; syncInputs();
      if (daterangeWrap) daterangeWrap.click();
      return;
    }

    searchParams = {
      propertyId: PROPERTY_ID,
      arrival: checkinVal,
      departure: checkoutVal,
      adults: guestsVal,
      children: childrenVal,
    };
    var searchData = {
      location: 'Hotel Mulin',
      check_in: checkinVal,
      check_out: checkoutVal,
      guests: guestsVal,
    };
    if (deepLink && deepLink.source) searchData.source = deepLink.source;
    if (offersLaeuft(searchParams)) return;
    gtmPush('search_availability', searchData);
    fetchOffers();
  });
}

// ========== DEEP LINK (Google Free Booking Links, Bauplan fbl-ibe K1b) ==========
// Ohne js/deeplink.js passiert hier nichts: der Code ist inert, bis die
// Verdrahtung den Script-Tag in index.html setzt.
function deepLinkConfig() {
  var properties = {};
  properties[PROPERTY_ID] = MAX_GUESTS;
  return {
    today: new Date(),
    properties: properties,
    langs: DEEPLINK_LANGS,
    defaultProperty: PROPERTY_ID
  };
}

function dateFromISO(iso) {
  var p = String(iso).split('-');
  return new Date(parseInt(p[0], 10), parseInt(p[1], 10) - 1, parseInt(p[2], 10), 12, 0, 0);
}

// Die Belegungs-Auswahl wird erst beim ersten Oeffnen gebaut und stuende sonst auf
// 2/0, waehrend die Suche mit den Zahlen des Deep Links laeuft.
function syncGuestCounts() {
  var a = document.getElementById('adultCount');
  var c = document.getElementById('childCount');
  if (a && guestInput) a.textContent = parseInt(guestInput.value) || 1;
  if (c && childInput) c.textContent = parseInt(childInput.value) || 0;
}

function applyDeepLink() {
  try {
    if (!window.amDeepLink || typeof window.amDeepLink.parse !== 'function') return;
    // Nach Ablehnung, Zurueck oder Neuladen laeuft die Auswahl der letzten Zahlung wie ein
    // Direktlink: frische Angebote und Preise, danach stehen die Angaben wieder im Formular.
    try { wieder = window.amZahlungAngaben.holen('start'); } catch (e) { wieder = null; }
    if (wieder && wieder.auswahl.suche) lande = String(wieder.auswahl.suche); else wieder = null;
    deepLink = window.amDeepLink.parse(lande, deepLinkConfig());
    var s = deepLink.search;
    // Ungueltige Daten: stille Rueckkehr zur normalen Startseite, keine Autosuche,
    // kein Dialog, keine Meldung.
    if (!s || !searchBtn) return;
    cal.checkin = dateFromISO(s.arrival);
    cal.checkout = dateFromISO(s.departure);
    cal.selecting = null;
    syncInputs();
    if (guestInput) guestInput.value = s.adults;
    if (childInput) childInput.value = s.children;
    syncGuestCounts();
    updateGuestsLabel();
    // Die Sprache setzt i18n.js ueber denselben ?lang=-Pfad; hier nichts tun.
    searchBtn.click();
    var applied = { step: 'deeplink' };
    if (deepLink.source) applied.source = deepLink.source;
    if (!wieder) gtmPush('deeplink_applied', applied);
  } catch (e) { /* Ein Deep Link darf die Seite nie brechen */ }
}

if (window.amDeepLink) {
  applyDeepLink();
} else {
  document.addEventListener('am:deeplink-ready', applyDeepLink, { once: true });
}

// Vergleich von Zimmer- und Ratencodes: mit oder ohne Property-Praefix,
// Gross- und Kleinschreibung egal.
function stripProperty(code) {
  var c = String(code === null || code === undefined ? '' : code).toUpperCase();
  var prefix = PROPERTY_ID.toUpperCase() + '-';
  return c.indexOf(prefix) === 0 ? c.slice(prefix.length) : c;
}

function codeMatches(wanted, candidates) {
  var w = stripProperty(wanted);
  if (!w) return false;
  for (var i = 0; i < candidates.length; i++) {
    var c = stripProperty(candidates[i]);
    if (c && c === w) return true;
  }
  return false;
}

function findPreselectIndex(pre) {
  for (var i = 0; i < currentOffers.length; i++) {
    var o = currentOffers[i];
    if (pre.room && !codeMatches(pre.room, [o.unitGroupId, o.unitGroupCode])) continue;
    if (pre.rate && !codeMatches(pre.rate, [o.ratePlanCode, o.ratePlanId])) continue;
    return i;
  }
  return -1;
}

// Der Gaestepreis hat eine eigene Rate und kommt erst mit dem Code: bis dahin dasselbe Zimmer
// mit denselben Bedingungen.
function gleichesZimmer(a) {
  for (var i = 0; i < currentOffers.length; i++) {
    if (currentOffers[i].unitGroupId === a.zimmer && currentOffers[i].category === a.art) return i;
  }
  return -1;
}

var GAST_FELDER = ['guest-first', 'guest-last', 'guest-email', 'guest-phone'];

function angabenMerken(gast) {
  try {
    var felder = {}, code = appliedPromo ? appliedPromo.code : (selectedOffer.gast === true ? gastGemerkt() : null);
    GAST_FELDER.forEach(function (id, i) { felder[id] = gast[i]; });
    var suche = ['arrival', 'departure', 'adults', 'children'].map(function (k) { return k + '=' + encodeURIComponent(searchParams[k]); });
    suche.push('room=' + encodeURIComponent(selectedOffer.unitGroupId), 'rate=' + encodeURIComponent(selectedOffer.ratePlanId));
    window.amZahlungAngaben.merken('start', {
      suche: '?' + suche.concat(window.amZahlungAngaben.kampagne(lande) || []).join('&'),
      zimmer: selectedOffer.unitGroupId, art: selectedOffer.category, extras: Object.keys(selectedUpsells), code: code || ''
    }, felder);
  } catch (e) { /* ohne Merken zahlen */ }
}

// Einmal je Seitenaufruf. Das Kaestchen zum Newsletter bleibt leer, der Code wird neu geprueft.
function angabenEinsetzen() {
  var a = wieder.auswahl, gast = wieder.gast;
  wieder = null;
  GAST_FELDER.forEach(function (id) {
    var feld = document.getElementById(id);
    if (feld && typeof gast[id] === 'string') feld.value = gast[id];
  });
  if (!selectedOffer) return;
  UPSELL_ITEMS.forEach(function (u) { if ((a.extras || []).indexOf(u.id) >= 0) selectedUpsells[u.id] = u; });
  renderUpsells();
  updatePriceDisplay();
  if (a.code && promoInput) { promoInput.value = a.code; applyPromoCode(); }
  schrittZeigen(guestForm.querySelector('.form-grid') || guestForm);
}

function cheapestGross() {
  var best = null;
  for (var i = 0; i < currentOffers.length; i++) {
    var g = getOfferGross(currentOffers[i]);
    if (g === null) continue;
    if (best === null || g < best) best = g;
  }
  return best;
}

// Preisprobe gegen den Betrag, den Google angezeigt hat. Verglichen wird das
// vorausgewaehlte, sonst das guenstigste Angebot; delta ist IBE minus Google,
// auf 0.05 gerundet. Toleranz 0.05, weil Rappenrundungen kein Befund sind.
function checkGooglePrice() {
  var google = parseFloat(deepLink.google.gtotal);
  if (!isFinite(google)) return;
  var reference = selectedOffer ? getOfferGross(selectedOffer) : cheapestGross();
  if (reference === null) return;
  if (Math.abs(reference - google) <= 0.05) return;
  gtmPush('deeplink_price_mismatch', {
    step: 'deeplink',
    delta: roundCHF(Math.round((reference - google) / 0.05) * 0.05)
  });
}

// Nach dem Rendern: Vorauswahl aus room/rate und die Preisprobe, beides genau
// einmal je Deep Link (renderOffers laeuft bei jedem Sprachwechsel neu).
function applyDeepLinkToOffers() {
  if (!deepLink || !deepLink.search) return;
  try {
    if (deepLink.preselect && !deepLinkPreselected) {
      var idx = findPreselectIndex(deepLink.preselect);
      if (idx < 0 && wieder) idx = gleichesZimmer(wieder.auswahl);
      if (idx >= 0) {
        deepLinkPreselected = true;
        deepLinkOfferIndex = idx;
        selectOffer(idx, true);
      }
      if (wieder) angabenEinsetzen();
    } else if (deepLinkOfferIndex >= 0) {
      // Der Sprachwechsel rendert die Liste neu und wirft die Markierung weg;
      // die Auswahl selbst bleibt bestehen, also nur die Klasse nachziehen.
      var card = offersGrid.querySelector('.offer-card[data-index="' + deepLinkOfferIndex + '"]');
      if (card) card.classList.add('selected');
    }
    if (!deepLinkPriceChecked && deepLink.google && deepLink.google.gtotal) {
      deepLinkPriceChecked = true;
      checkGooglePrice();
    }
  } catch (e) { /* Ein Deep Link darf die Angebotsliste nie brechen */ }
}

function showSkeletonCards() {
  if (!offersGrid) return;
  var html = '';
  for (var s = 0; s < 3; s++) {
    html += '<div class="skeleton-card" aria-hidden="true">';
    html += '<div class="skeleton skeleton-line w-40"></div>';
    html += '<div class="skeleton skeleton-line h-md w-60"></div>';
    html += '<div class="skeleton skeleton-line w-80"></div>';
    html += '<div class="skeleton skeleton-line h-lg w-40"></div>';
    html += '<div class="skeleton skeleton-line w-60"></div>';
    html += '<div class="skeleton skeleton-line h-btn w-100"></div>';
    html += '</div>';
  }
  offersGrid.innerHTML = html;
}

// Doppeltipp auf "Suchen" (Befund 8 Stresstest 17.12.): dieselbe Abfrage laeuft nur
// einmal. Eine Abfrage mit anderen Werten bricht die laufende ab, ausgewertet wird nur
// die letzte; eine spaete Antwort der alten Abfrage ueberschreibt nichts mehr.

function offersQuery(params) {
  var query = '';
  var keys = Object.keys(params || {});
  for (var i = 0; i < keys.length; i++) {
    if (i > 0) query += '&';
    query += encodeURIComponent(keys[i]) + '=' + encodeURIComponent(params[keys[i]]);
  }
  return query;
}

function offersLaeuft(params) {
  return !!offersLauf.query && offersLauf.query === offersQuery(params);
}

function fetchOffers() {
  if (!bookingSection || !offersGrid || !offersLoading) return;
  var query = offersQuery(searchParams);
  if (offersLaeuft(searchParams)) return;
  if (offersLauf.ctrl) { try { offersLauf.ctrl.abort(); } catch (e) { /* alt */ } }
  var nr = ++offersLauf.nr;
  var wiederholt = !!wieder;
  offersLauf.query = query;
  offersLauf.ctrl = (typeof AbortController === 'function') ? new AbortController() : null;
  var fertig = function () {
    if (nr !== offersLauf.nr) return false;
    offersLauf.query = '';
    offersLauf.ctrl = null;
    return true;
  };
  bookingSection.style.display = 'block';
  offersGrid.innerHTML = '';
  if (guestForm) guestForm.style.display = 'none';
  if (bookingStatus) bookingStatus.style.display = 'none';
  selectedOffer = null;
  gastAnfrage++;
  gastDienst = false;
  angebotsAntwort = null;
  gastVergessen();
  showSkeletonCards();

  setTimeout(function () {
    if (wiederholt && selectedOffer) return;  // die Angaben stehen schon wieder da, dort bleibt der Gast
    bookingSection.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, 100);

  var fetchOpts = { mode: 'cors' };
  if (offersLauf.ctrl) fetchOpts.signal = offersLauf.ctrl.signal;

  fetch(API_BASE + '/api/offers?' + query, fetchOpts)
  .then(function (res) {
    if (!res.ok) {
      return res.json().then(function (errData) {
        throw new Error(errData.error || 'Failed to fetch offers (HTTP ' + res.status + ')');
      }).catch(function () {
        throw new Error('Failed to fetch offers (HTTP ' + res.status + ')');
      });
    }
    return res.json();
  })
  .then(function (data) {
    if (!fertig()) return;
    offersLoading.style.display = 'none';
    currentOffers = (data.offers || []).map(normalizeOffer);
    gastDienst = traegtGast(data.offers);
    angebotsAntwort = data;
    var viewData = {
      location: 'Hotel Mulin',
      offer_count: currentOffers.length,
    };
    if (deepLink && deepLink.source) viewData.source = deepLink.source;
    gtmPush('view_offers', viewData);
    if (currentOffers.length === 0) {
      offersGrid.innerHTML = '<div class="no-offers"><p>' + (window.t ? window.t('booking.no_offers') : 'Keine Verfügbarkeit für die gewählten Daten. Bitte versuchen Sie andere Daten.') + '</p></div>'
        + soldOutMicrodata();
      return;
    }
    renderOffers(data);
    schrittMerken('angebote');
  })
  .catch(function (err) {
    if (!fertig()) return;
    offersLoading.style.display = 'none';
    gtmPush('booking_error', { error_message: err.message || 'Unknown error', step: 'fetch_offers' });
    var msg = window.t ? window.t('booking.unable_to_check') : 'Verfügbarkeit kann momentan nicht geprüft werden.';
    if (err.message && err.message.indexOf('Failed to fetch') !== -1) {
      msg = window.t ? window.t('booking.server_waking') : 'Unser Buchungsserver startet gerade (~30 Sekunden beim ersten Laden). Bitte klicken Sie gleich nochmal auf "Suchen".';
    }

    var noOffersDiv = document.createElement('div');
    noOffersDiv.className = 'no-offers';
    noOffersDiv.setAttribute('role', 'alert');

    var msgP = document.createElement('p');
    msgP.textContent = msg;
    msgP.style.cssText = 'font-size:.95rem;color:var(--color-text);margin-bottom:.5rem;font-weight:500;';
    noOffersDiv.appendChild(msgP);

    var helpP = document.createElement('p');
    helpP.style.cssText = 'font-size:.82rem;color:var(--color-text-muted);margin-bottom:1rem;';
    helpP.textContent = window.t ? window.t('booking.error_help') : 'Bitte versuchen Sie es erneut oder kontaktieren Sie uns unter mulin@amanthos.com';
    noOffersDiv.appendChild(helpP);

    var retryBtn = document.createElement('button');
    retryBtn.className = 'btn btn-accent';
    retryBtn.style.marginTop = '.5rem';
    retryBtn.innerHTML = (window.t ? window.t('booking.try_again') : 'Erneut versuchen');
    retryBtn.addEventListener('click', function () {
      var sb = document.getElementById('bookingSearchBtn');
      if (sb) sb.click();
    });
    noOffersDiv.appendChild(retryBtn);

    offersGrid.innerHTML = '';
    offersGrid.appendChild(noOffersDiv);
    console.error('Offers error:', err);
  });
}

// ========== ZURUECK-TASTE (Befund 7 Stresstest 17.12.) ==========
// Angebote und Formular sind eigene Eintraege im Verlauf (gleiche Adresse, kein Neuladen).
// Zurueck fuehrt vom Formular zu den Angeboten und von dort zur Suchleiste, statt die
// Seite zu verlassen; Vor zeigt sie wieder, mit Auswahl und Eingaben. Nach dem Absenden
// einer Buchung greift das nicht mehr: ein Formular wird nie wieder geoeffnet.

function schrittMerken(schritt) {
  if (buchungGesendet || !window.history || typeof window.history.pushState !== 'function') return;
  var st = window.history.state;
  var alt = st && st.amBuchung;
  if (alt === schritt) return;
  try {
    if (!alt || (alt === 'angebote' && schritt === 'formular')) {
      window.history.pushState({ amBuchung: schritt }, '');
    } else {
      window.history.replaceState({ amBuchung: schritt }, '');
    }
  } catch (e) { /* ohne Verlauf bleibt alles wie bisher */ }
}

function kopfHoehe() {
  var nav = document.getElementById('nav');
  return nav ? nav.offsetHeight : 0;
}

// Anfang eines Schritts unter die feste Kopfzeile holen. Mit block 'center' landete ein
// Formular, das hoeher ist als der Bildschirm, in der Mitte (Befund 12: am Handy lagen
// die Extras 626 px ueber der Sicht).
function schrittZeigen(el) {
  if (!el) return;
  var top = el.getBoundingClientRect().top + (window.pageYOffset || 0) - kopfHoehe() - 12;
  try { window.scrollTo({ top: Math.max(0, top), behavior: 'smooth' }); } catch (e) { window.scrollTo(0, Math.max(0, top)); }
}

function kartenMarkieren(index) {
  if (!offersGrid) return;
  offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
    card.classList.toggle('selected', parseInt(card.getAttribute('data-index')) === index);
  });
}

function schrittWiederherstellen(schritt) {
  if (buchungGesendet || !bookingSection || !offersGrid) return;
  var hatAngebote = !!offersGrid.querySelector('.offer-card');
  if (schritt === 'formular' && selectedOffer && guestForm && hatAngebote) {
    bookingSection.style.display = 'block';
    kartenMarkieren(currentOffers.indexOf(selectedOffer));
    guestForm.style.display = 'block';
    schrittZeigen(guestForm);
  } else if ((schritt === 'angebote' || schritt === 'formular') && hatAngebote) {
    bookingSection.style.display = 'block';
    if (guestForm) guestForm.style.display = 'none';
    kartenMarkieren(-1);
    schrittZeigen(bookingSection);
  } else if (!schritt) {
    // Ein Sprung zu einem anderen Abschnitt der Seite gehoert dem Browser.
    var hash = window.location.hash;
    if (hash && hash !== '#booking') return;
    if (guestForm) guestForm.style.display = 'none';
    kartenMarkieren(-1);
    var bar = document.getElementById('bookingBar');
    if (bar && hatAngebote) schrittZeigen(bar);
  }
}

window.addEventListener('popstate', function (e) {
  schrittWiederherstellen(e.state && e.state.amBuchung);
});

// ========== MICRODATA (Bauplan fbl-ibe, K2) ==========
// Google prueft den Preis auf der Seite. Deshalb steht in price genau der Betrag,
// den die Karte sichtbar als Gesamt zeigt: Zimmerpreis plus Kurtaxe, wenn die Route
// sie getrennt ausweist (bei MUBRIG der Fall), sonst nur der Zimmerpreis. Die
// getrennte Kurtaxe steht als genau eine priceComponent (City tax, GenericTax);
// fuer den Zimmerpreis gibt es keinen Komponententyp, also keine zweite.
function hotelMicrodataOpen() {
  return '<div itemscope itemtype="https://schema.org/Hotel" data-am-microdata="1">'
    + '<meta itemprop="name" content="' + escapeHtml(PROPERTY_NAME) + '">'
    + '<meta itemprop="identifier" content="' + escapeHtml(PROPERTY_ID) + '">';
}

// checkinTime und checkoutTime sind DateTime, nicht blosse Daten.
function offerStayMicrodata() {
  var html = '';
  if (searchParams.arrival) {
    html += '<meta itemprop="checkinTime" content="' + escapeHtml(searchParams.arrival + CHECKIN_TIME) + '">';
  }
  if (searchParams.departure) {
    html += '<meta itemprop="checkoutTime" content="' + escapeHtml(searchParams.departure + CHECKOUT_TIME) + '">';
  }
  html += '<meta itemprop="numAdults" content="' + (parseInt(searchParams.adults) || 1) + '">';
  html += '<meta itemprop="numChildren" content="' + (parseInt(searchParams.children) || 0) + '">';
  return html;
}

// Sichtbarer Bruttobetrag einer Karte. Die Kurtaxe kommt nur dazu, wenn sie
// separat ausgewiesen ist; mit included true liefert getOfferCityTax 0.
function getOfferGross(offer) {
  var total = offer && offer.totalGrossAmount;
  if (!total || typeof total.amount !== 'number' || !isFinite(total.amount)) return null;
  return roundCHF(total.amount + getOfferCityTax(offer));
}

function offerPriceMicrodata(offer) {
  var gross = getOfferGross(offer);
  if (gross === null) return '';
  var tax = getOfferCityTax(offer);
  var html = '<div itemprop="priceSpecification" itemscope itemtype="https://schema.org/CompoundPriceSpecification">'
    + '<meta itemprop="price" content="' + gross.toFixed(2) + '">'
    + '<meta itemprop="priceCurrency" content="CHF">';
  if (tax > 0) {
    html += '<div itemprop="priceComponent" itemscope itemtype="https://schema.org/UnitPriceSpecification">'
      + '<meta itemprop="name" content="City tax">'
      + '<meta itemprop="priceComponentType" content="GenericTax">'
      + '<meta itemprop="price" content="' + tax.toFixed(2) + '">'
      + '<meta itemprop="priceCurrency" content="CHF">'
      + '</div>';
  }
  return html + '</div>';
}

function soldOutMicrodata() {
  return hotelMicrodataOpen()
    + '<div itemprop="makesOffer" itemscope itemtype="https://schema.org/Offer https://schema.org/LodgingReservation">'
    + '<meta itemprop="availability" content="https://schema.org/SoldOut">'
    + offerStayMicrodata()
    + '</div></div>';
}

// Kostenlose Stornierung noch moeglich: nur mit einer Frist, die in der Zukunft liegt.
// Nach Ablauf liefert Apaleo den Zeitpunkt der Abfrage als Frist.
function nochStornierbar(offer) {
  var fee = offer.cancellationFee || {};
  return offer.category === 'Refundable' && Date.parse(fee.dueDateTime || '') > Date.now();
}

function renderOffers(data) {
  var html = '';
  var nights = data.nights || 1;

  var nightLabel = nights === 1 ? (window.t ? window.t('booking.night') : 'Nacht') : (window.t ? window.t('booking.nights') : 'Nächte');
  var adultLabel = data.adults == 1 ? (window.t ? window.t('booking.adult_singular') : 'Erwachsener') : (window.t ? window.t('booking.adults_plural') : 'Erwachsene');
  var childrenCount = parseInt(searchParams.children) || 0;
  var guestSummary = data.adults + ' ' + adultLabel;
  if (childrenCount > 0) {
    var childLabel = childrenCount === 1 ? (window.t ? window.t('booking.child_singular') : 'Kind') : (window.t ? window.t('booking.children_plural') : 'Kinder');
    guestSummary += ', ' + childrenCount + ' ' + childLabel;
  }

  html += '<div class="offers-summary">';
  html += '<div class="offers-summary-dates">' + escapeHtml(summaryDates(data.arrival, data.departure)) + '</div>';
  html += '<div class="offers-summary-detail">' + nights + ' ' + nightLabel + ' &middot; ' + guestSummary + '</div>';
  html += '</div>';

  // Alle Karten stehen in genau einem Hotel-Knoten; die Karte selbst ist der
  // Offer-Knoten (siehe renderOfferCard).
  html += hotelMicrodataOpen();

  var refundable = currentOffers.filter(function (o) { return o.category === 'Refundable'; });
  var nonRefundable = currentOffers.filter(function (o) { return o.category === 'Non-Refundable'; });

  // Die flexible Rate steht zuerst, solange sie noch kostenlos stornierbar ist. Danach
  // bringt sie dem Gast nichts mehr, und der guenstigere Preis steht wieder oben.
  function nichtErstattbar() {
    if (!nonRefundable.length) return;
    html += '<h2 class="offers-category-title">' + (window.t ? window.t('booking.best_price_label') : 'Bester Preis') + '</h2>';
    html += '<div class="offers-grid-wrap">';
    nonRefundable.forEach(function (offer) {
      html += renderOfferCard(offer, 'non-refundable', currentOffers.indexOf(offer), true);
    });
    html += '</div>';
  }
  function flexibel() {
    if (!refundable.length) return;
    html += '<h2 class="offers-category-title">' + (window.t ? window.t('booking.flexible_label') : 'Flexibel') + '</h2>';
    html += '<div class="offers-grid-wrap">';
    refundable.forEach(function (offer) {
      html += renderOfferCard(offer, 'refundable', currentOffers.indexOf(offer), false);
    });
    html += '</div>';
  }
  if (refundable.some(nochStornierbar)) { flexibel(); nichtErstattbar(); }
  else { nichtErstattbar(); flexibel(); }

  html += '</div>';

  offersGrid.innerHTML = html;
  offersGrid.querySelectorAll('.offer-card').forEach(function (card) {
    card.addEventListener('click', function () {
      var idx = parseInt(this.getAttribute('data-index'));
      selectOffer(idx);
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        var idx = parseInt(this.getAttribute('data-index'));
        selectOffer(idx);
      }
    });
  });

  applyDeepLinkToOffers();
}

// Storno-Bedingung aus Apaleo cancellationFee + Kategorie in lesbaren Text uebersetzen.
// Frueher zeigte die Karte nur "Bester Preis"/"Flexibel"; der Gast soll die konkrete
// Bedingung (inkl. Frist) sehen.
function formatPolicyDate(iso) {
  var d = new Date(iso);
  if (isNaN(d.getTime())) return '';
  var day = ('0' + d.getDate()).slice(-2);
  var mon = ('0' + (d.getMonth() + 1)).slice(-2);
  return day + '.' + mon + '.' + d.getFullYear();
}
function getCancellationPolicy(offer) {
  if (!offer) return { free: false, text: '' };
  if (offer.category === 'Non-Refundable') {
    return { free: false, text: tFallback('booking.policy_nonref', 'Nicht erstattbar, keine kostenlose Stornierung') };
  }
  var fee = offer.cancellationFee || {};
  var due = fee.dueDateTime ? formatPolicyDate(fee.dueDateTime) : '';
  if (due) {
    return { free: true, text: tFallback('booking.policy_free_until', 'Kostenlose Stornierung bis') + ' ' + due };
  }
  return { free: true, text: tFallback('booking.policy_free', 'Kostenlose Stornierung') };
}
function cancellationPolicyHtml(offer) {
  var pol = getCancellationPolicy(offer);
  if (!pol.text) return '';
  var icon = pol.free
    ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#2e7d32" stroke-width="2.5"><polyline points="20 6 9 17 4 12"/></svg>'
    : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="11" width="18" height="11" rx="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>';
  return '<div class="offer-cancel-policy" style="font-size:.78rem;color:var(--color-text-muted);margin:.1rem 0 .4rem;display:flex;align-items:center;gap:.35rem;line-height:1.3;">'
    + icon + '<span>' + escapeHtml(pol.text) + '</span></div>';
}

function renderOfferCard(offer, categoryClass, index, isBestPrice) {
  var total = offer.totalGrossAmount || {};
  var perNight = offer.averagePerNight || {};
  var currency = 'CHF';
  var totalAmount = total.amount ? (Math.round(total.amount * 100) / 100).toFixed(2) : '\u2014';
  var perNightAmount = perNight.amount ? (Math.round(perNight.amount * 100) / 100).toFixed(2) : '\u2014';

  var unitName = offer._displayUnitGroupName || offer.unitGroupName || '';
  var html = '<div class="offer-card' + (isBestPrice ? ' best-price' : '') + '" data-index="' + index + '" tabindex="0" role="button"'
    + ' itemprop="makesOffer" itemscope itemtype="https://schema.org/Offer https://schema.org/LodgingReservation">';
  html += '<meta itemprop="availability" content="https://schema.org/InStock">';
  html += offerStayMicrodata();
  html += offerPriceMicrodata(offer);
  html += '<div class="offer-card-top">';
  html += '<div class="offer-unit">' + escapeHtml(unitName || (window.t ? window.t('booking.room') : 'Zimmer')) + '</div>';
  html += '<span class="offer-category ' + categoryClass + '">' + (categoryClass === 'refundable' ? (window.t ? window.t('booking.flexible') : 'Flexibel') : (window.t ? window.t('booking.best_price_tag') : 'Bester Preis')) + '</span>';
  html += '</div>';
  var rateLabel = offer._displayName || offer.ratePlanName || '';
  html += '<div class="offer-rate-name">' + escapeHtml(rateLabel) + '</div>';
  if (offer._discountBadge) {
    html += '<div class="offer-discount-badge">' + escapeHtml(offer._discountBadge) + '</div>';
  }
  html += cancellationPolicyHtml(offer);
  html += '<div class="offer-bottom">';
  html += '<div>';
  html += '<div class="offer-pricing">';
  html += '<div class="offer-price">CHF ' + perNightAmount + ' <small>' + (window.t ? window.t('booking.per_night') : '/ Nacht') + '</small></div>';
  html += '<div class="offer-total">CHF ' + totalAmount + ' ' + (window.t ? window.t('booking.total') : 'total') + '</div>';
  var cardCityTax = getOfferCityTax(offer);
  if (cardCityTax > 0 && total.amount) {
    var cardBrutto = roundCHF(total.amount + cardCityTax);
    html += '<div class="offer-citytax" style="font-size:.74rem;color:var(--color-text-muted);margin-top:.2rem;">+ CHF ' + cardCityTax.toFixed(2) + ' ' + tFallback('booking.citytax', 'Kurtaxe') + '</div>';
    html += '<div class="offer-brutto" style="font-size:.85rem;font-weight:700;color:var(--color-primary);margin-top:.1rem;">CHF ' + cardBrutto.toFixed(2) + ' ' + tFallback('booking.summary_total', 'Gesamt') + '</div>';
  } else if (offer.cityTax && offer.cityTax.included && offer.cityTax.amount > 0) {
    html += '<div class="offer-citytax" style="font-size:.74rem;color:var(--color-text-muted);margin-top:.2rem;">' + tFallback('booking.citytax_included', 'inkl. Kurtaxe') + '</div>';
  }
  html += '</div>';
  html += '<div class="offer-trust">';
  html += '<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> ';
  html += (window.t ? window.t('booking.best_rate_guaranteed') : 'Bestpreis-Garantie');
  html += '</div>';
  html += '</div>';
  html += '<div class="offer-select-btn">' + (window.t ? window.t('booking.select') : 'Auswählen') + '</div>';
  html += '</div>';
  html += '</div>';
  return html;
}

function selectOffer(index, ausDirektlink) {
  selectedOffer = currentOffers[index];
  if (!selectedOffer || !guestForm) return;

  gtmPush('select_offer', {
    rate_name: selectedOffer.ratePlanName || '',
    category: selectedOffer.category || '',
    total_price: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.amount : 0,
    currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
    unit_type: selectedOffer.unitGroupName || ''
  });

  kartenMarkieren(index);

  guestForm.style.display = 'block';
  if (bookingStatus) bookingStatus.style.display = 'none';

  appliedPromo = null;
  selectedUpsells = {};
  var promoMsg = document.getElementById('promoMessage');
  if (promoMsg) promoMsg.textContent = '';
  var promoInp = document.getElementById('promoCodeInput');
  if (promoInp) promoInp.value = '';
  gastAuswahl(promoInp, promoMsg);
  updatePriceDisplay();
  renderUpsells();

  gtmPush('begin_checkout', {
    rate_name: selectedOffer.ratePlanName || '',
    total_price: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.amount : 0,
    currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
    extras_total: getUpsellTotal()
  });

  schrittMerken('formular');
  // Vorauswahl aus dem Direktlink (Befund K1, Klickpfad 18.12.2026): der Gast sieht die
  // gewaehlte Karte mit Zimmer und Preis. Der Anfang des Formulars sind die Zusatzleistungen,
  // dort landete der Direktlink rund 1500 px unter dem Preis. Ein Tipp fuehrt wie bisher
  // an den Anfang des Formulars.
  var karte = ausDirektlink && offersGrid ? offersGrid.querySelector('.offer-card[data-index="' + index + '"]') : null;
  schrittZeigen(karte || guestForm);
}

// Text aus der Sprachdatei. Solange sie laedt, gibt window.t den Schluessel zurueck; beim
// Direktlink kommen die Angebote oft vorher (Befund K4: "CHF 25.00 / booking.per_day").
// Dann gilt der Ersatz in der Sprache der Seite.
function textOder(key, de, en) {
  var v = window.t ? window.t(key) : null;
  if (v && v !== key) return v;
  return (window.getLang && window.getLang() === 'en') ? en : de;
}

// Upsell rendering
function renderUpsells() {
  var grid = document.getElementById('upsellGrid');
  if (!grid) return;
  var html = '';
  UPSELL_ITEMS.forEach(function (item) {
    var name = window.t ? window.t(item.nameKey) : item.nameFallback;
    var desc = window.t ? window.t(item.descKey) : item.descFallback;
    if (name === item.nameKey) name = item.nameFallback;
    if (desc === item.descKey) desc = item.descFallback;
    // Neu gezeichnet wird auch nach dem Laden der Sprachdatei: die Auswahl bleibt markiert.
    var gewaehlt = !!selectedUpsells[item.id];
    html += '<div class="upsell-card' + (gewaehlt ? ' selected' : '') + '" data-upsell-id="' + item.id +
      '" tabindex="0" role="checkbox" aria-checked="' + gewaehlt + '">';
    html += '<span class="upsell-card-icon">' + item.icon + '</span>';
    html += '<div class="upsell-card-info">';
    html += '<div class="upsell-card-name">' + escapeHtml(name) + '</div>';
    html += '<div class="upsell-card-desc">' + escapeHtml(desc) + '</div>';
    html += '</div>';
    var priceCents = Math.round(item.price * 100);
    var priceLabel = 'CHF ' + (priceCents / 100).toFixed(2);
    if (item.perDay) priceLabel += ' / ' + textOder('booking.per_day', 'Tag', 'day');
    html += '<span class="upsell-card-price">' + priceLabel + '</span>';
    html += '<div class="upsell-card-check"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="3"><polyline points="20 6 9 17 4 12"/></svg></div>';
    html += '</div>';
  });
  grid.innerHTML = html;

  grid.querySelectorAll('.upsell-card').forEach(function (card) {
    card.addEventListener('click', function () {
      var id = this.dataset.upsellId;
      if (selectedUpsells[id]) {
        delete selectedUpsells[id];
        this.classList.remove('selected');
        this.setAttribute('aria-checked', 'false');
      } else {
        var item = UPSELL_ITEMS.find(function (u) { return u.id === id; });
        if (item) {
          selectedUpsells[id] = item;
          this.classList.add('selected');
          this.setAttribute('aria-checked', 'true');
        }
      }
      updatePriceDisplay();
    });
    card.addEventListener('keydown', function (e) {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); this.click(); }
    });
  });
}

function getBookingNights() {
  if (!searchParams.arrival || !searchParams.departure) return 1;
  var d1 = new Date(searchParams.arrival + 'T00:00:00');
  var d2 = new Date(searchParams.departure + 'T00:00:00');
  var nights = Math.round((d2 - d1) / 86400000);
  return nights > 0 ? nights : 1;
}

function getUpsellTotal() {
  var totalCents = 0;
  var nights = getBookingNights();
  Object.keys(selectedUpsells).forEach(function (id) {
    var item = selectedUpsells[id];
    var priceCents = Math.round(item.price * 100);
    totalCents += item.perDay ? priceCents * nights : priceCents;
  });
  return totalCents / 100;
}

function getUpsellComment() {
  var items = [];
  var nights = getBookingNights();
  Object.keys(selectedUpsells).forEach(function (id) {
    var item = selectedUpsells[id];
    var priceCents = Math.round(item.price * 100);
    if (item.perDay && nights > 1) {
      var totalCents = priceCents * nights;
      items.push(item.nameFallback + ' (CHF ' + (priceCents / 100).toFixed(2) + ' x ' + nights + ' = CHF ' + (totalCents / 100).toFixed(2) + ')');
    } else {
      items.push(item.nameFallback + ' (CHF ' + (priceCents / 100).toFixed(2) + ')');
    }
  });
  return items.length > 0 ? ' | Add-ons: ' + items.join(', ') : '';
}

// Promo code functions, validated server-side
function applyPromoCode() {
  var input = document.getElementById('promoCodeInput');
  var msg = document.getElementById('promoMessage');
  if (!input || !msg) return;
  var code = input.value.trim().toUpperCase();
  if (!code) { msg.textContent = window.t ? window.t('booking.promo_enter') : 'Bitte geben Sie einen Promo-Code ein.'; msg.style.color = 'var(--color-error)'; return; }
  if (gastWeg(code)) { gastcodeEinloesen(code, msg); return; }
  msg.textContent = window.t ? window.t('booking.promo_checking') : 'Wird geprüft...';
  msg.style.color = 'var(--color-text-muted)';
  fetch(API_BASE + '/api/validate-promo', {
    method: 'POST',
    headers: {'Content-Type': 'application/json'},
    body: JSON.stringify({code: code, propertyId: PROPERTY_ID}),
    mode: 'cors',
  })
  .then(function(r) { return r.json(); })
  .then(function(data) {
    if (data.valid) {
      appliedPromo = {code: code, discount: data.discount, label: data.label};
      if (data.fixedPrice != null) appliedPromo.fixedPrice = data.fixedPrice;
      msg.textContent = (window.t ? window.t('booking.promo_applied') : 'Promo-Code eingelöst!') + ' -' + data.label;
      msg.style.color = '#059669';
      gtmPush('promo_code_applied', { promo_code: code, discount: data.label });
    } else {
      appliedPromo = null;
      msg.textContent = window.t ? window.t('booking.promo_invalid') : 'Ungültiger Promo-Code.';
      msg.style.color = 'var(--color-error)';
    }
    updatePriceDisplay();
  })
  .catch(function() {
    msg.textContent = window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.';
    msg.style.color = 'var(--color-error)';
  });
}

function getDiscountedTotal() {
  if (!selectedOffer || !selectedOffer.totalGrossAmount || !appliedPromo) return null;
  var totalCents;
  if (appliedPromo.fixedPrice != null) {
    totalCents = Math.round(appliedPromo.fixedPrice * 100);
  } else {
    totalCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
    totalCents = Math.round(totalCents * (1 - appliedPromo.discount));
  }
  return { amount: totalCents / 100, currency: selectedOffer.totalGrossAmount.currency };
}

// Compute the cents breakdown for the selected offer. Promo applies to
// room + add-ons only; the city tax (Kurtaxe) is a tax and is never discounted.
function getPriceBreakdown() {
  if (!selectedOffer || !selectedOffer.totalGrossAmount) return null;
  var roomCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
  var upsellCents = Math.round(getUpsellTotal() * 100);
  var cityTaxCents = Math.round(getCityTaxTotal() * 100);
  var promoCents = 0;
  if (appliedPromo) {
    if (appliedPromo.fixedPrice != null) {
      promoCents = (roomCents + upsellCents) - Math.round(appliedPromo.fixedPrice * 100);
    } else {
      promoCents = Math.round((roomCents + upsellCents) * appliedPromo.discount);
    }
    if (promoCents < 0) promoCents = 0;
  }
  var roomUpsellNet = (roomCents + upsellCents) - promoCents;
  return {
    currency: selectedOffer.totalGrossAmount.currency || 'CHF',
    roomCents: roomCents,
    upsellCents: upsellCents,
    cityTaxCents: cityTaxCents,
    promoCents: promoCents,
    roomUpsellNet: roomUpsellNet,         // what the room+add-ons cost after promo
    totalCents: roomUpsellNet + cityTaxCents,  // brutto grand total
  };
}

function updatePriceDisplay() {
  var box = document.getElementById('priceSummary');
  var b = getPriceBreakdown();
  if (!box || !b) { if (box) { box.style.display = 'none'; box.innerHTML = ''; } updatePayHint(); return; }
  var cur = b.currency;
  function line(label, cents, opts) {
    opts = opts || {};
    var color = opts.muted ? 'var(--color-text-muted)' : 'var(--color-text)';
    var weight = opts.big ? '700' : (opts.muted ? '400' : '500');
    var size = opts.big ? '1.05rem' : '.9rem';
    var sign = opts.negative ? '− ' : '';
    return '<div style="display:flex;justify-content:space-between;align-items:baseline;padding:.18rem 0;color:' + color + ';font-size:' + size + ';font-weight:' + weight + ';">' +
      '<span>' + label + '</span><span>' + sign + cur + ' ' + (Math.abs(cents) / 100).toFixed(2) + '</span></div>';
  }
  var html = '';
  html += line(tFallback('booking.summary_room', 'Zimmer'), b.roomCents, {});
  if (b.upsellCents > 0) html += line(tFallback('booking.summary_addons', 'Add-ons'), b.upsellCents, { muted: true });
  if (b.promoCents > 0) html += line((appliedPromo && appliedPromo.label ? appliedPromo.label + ' ' : '') + tFallback('booking.summary_discount', 'Rabatt'), b.promoCents, { muted: true, negative: true });
  if (b.cityTaxCents > 0) html += line(tFallback('booking.citytax', 'Kurtaxe'), b.cityTaxCents, { muted: true });
  html += '<div style="border-top:1px solid var(--color-border,#e5e5e5);margin:.4rem 0;"></div>';
  html += line(tFallback('booking.summary_total', 'Gesamtbetrag'), b.totalCents, { big: true });
  if (b.cityTaxCents > 0) {
    html += '<div style="font-size:.72rem;color:var(--color-text-muted);margin-top:.3rem;">' + tFallback('booking.citytax_note', 'inkl. Kurtaxe, wird mit der Buchung bezahlt') + '</div>';
  }
  box.innerHTML = html;
  box.style.display = 'block';
  updatePayHint();
}

// Letzter Knopf und Zeile darueber (V1, Freigabe K-3356 a): der Gast soll vor dem Klick
// wissen, dass jetzt die Zahlung folgt, was sie kostet und wann die Reservierung ohne
// Zahlung verfaellt. Die Frist kommt aus js/zahlung.js, die Stornofrist aus dem Angebot.
var CONFIRM_ICON = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg> ';
function confirmBtnHtml() {
  var b = getPriceBreakdown();
  if (!b || b.totalCents <= 0) return CONFIRM_ICON + escapeHtml(tFallback('booking.confirm_reservation', 'Reservierung bestätigen'));
  return CONFIRM_ICON + escapeHtml(tFallback('booking.pay_continue', 'Weiter zur Zahlung') + ' · ' + b.currency + ' ' + (b.totalCents / 100).toFixed(2));
}
// Zahlung in der eigenen Seite (js/zahlung-drin.js): das Modul entscheidet allein, aus der
// Angebotsantwort. Fehlt es oder das Feld, laeuft alles ueber den Zahlungslink.
function zahlungDrin() {
  return !!window.amZahlungDrin && window.amZahlungDrin.moeglich(angebotsAntwort);
}
var PAY_HINT_DRIN = {
  de: 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ihre Buchung entsteht erst mit der erfolgreichen Zahlung.',
  en: 'You pay the full amount by card or Twint now. Your booking is only made once the payment has gone through.'
};
function payHintText() {
  var b = getPriceBreakdown();
  if (!b || b.totalCents <= 0) return '';
  var drin = zahlungDrin();
  var frist = (window.amZahlung && window.amZahlung.FRIST_MIN) || 90;
  var text = drin ? PAY_HINT_DRIN[gastSprache()] || PAY_HINT_DRIN.en : tFallback('booking.pay_hint', 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ohne Zahlung verfällt die Reservierung nach {frist} Minuten.').replace('{frist}', String(frist));
  var fee = selectedOffer.cancellationFee || {};
  var due = selectedOffer.category !== 'Non-Refundable' && fee.dueDateTime ? formatPolicyDate(fee.dueDateTime) : '';
  if (due) text += ' ' + tFallback('booking.pay_hint_free_until', 'Kostenlose Stornierung bis {datum}.').replace('{datum}', due);
  if (!drin) text += ' ' + tFallback('booking.pay_hint_language', 'Die Zahlungsseite erscheint in der Sprache Ihres Browsers, Sie können sie dort umstellen.');
  return text;
}
function updatePayHint() {
  var hint = document.getElementById('payHint');
  if (hint) {
    var text = payHintText();
    hint.textContent = text;
    hint.hidden = !text;
  }
  if (confirmBtn && !confirmBtn.disabled) confirmBtn.innerHTML = confirmBtnHtml();
}
document.addEventListener('languageChanged', function () {
  try { updatePayHint(); } catch (e) { /* nie die Seite brechen */ }
});

// Confirm booking
if (confirmBtn) {
  confirmBtn.addEventListener('click', function () {
    if (!selectedOffer) return;
    var firstName = document.getElementById('guest-first').value.trim();
    var lastName = document.getElementById('guest-last').value.trim();
    var email = document.getElementById('guest-email').value.trim();
    var phone = document.getElementById('guest-phone').value.trim();

    if (!firstName || !lastName || !email) {
      showStatus('error', window.t ? window.t('booking.validation_fill_required') : 'Bitte füllen Sie alle Pflichtfelder aus (Vorname, Nachname, E-Mail).');
      return;
    }
    if (!isValidEmail(email)) {
      showStatus('error', window.t ? window.t('booking.validation_valid_email') : 'Bitte geben Sie eine gültige E-Mail-Adresse ein.');
      return;
    }
    // Eine Meldung aus einem frueheren Klick bleibt sonst stehen, waehrend die Buchung laeuft (V5).
    if (bookingStatus) bookingStatus.style.display = 'none';

    gtmPush('submit_booking', {
      location: 'Hotel Mulin',
      rate_name: selectedOffer.ratePlanName || '',
      promo_code: appliedPromo ? appliedPromo.code : '',
    });

    var roomCents = selectedOffer.totalGrossAmount ? Math.round(selectedOffer.totalGrossAmount.amount * 100) : 0;

    var commentParts = ['Booked via hotelmulin.ch'];
    if (appliedPromo) commentParts.push('Promo: ' + appliedPromo.code + ' (' + appliedPromo.label + ' off)');
    commentParts.push(getUpsellComment());

    // Build structured upsell list for folio charges
    var upsellsList = [];
    var bookingNights = getBookingNights();
    Object.keys(selectedUpsells).forEach(function (id) {
      var item = selectedUpsells[id];
      var priceCents = Math.round(item.price * 100);
      var totalCents = item.perDay ? priceCents * bookingNights : priceCents;
      upsellsList.push({ id: item.id, name: item.nameFallback, price: totalCents / 100, unitPrice: item.price, perDay: !!item.perDay, nights: item.perDay ? bookingNights : 1 });
    });

    var upsellCents = Math.round(getUpsellTotal() * 100);
    var fullCents = roomCents + upsellCents;
    if (appliedPromo) {
      if (appliedPromo.fixedPrice != null) {
        fullCents = Math.round(appliedPromo.fixedPrice * 100);
      } else {
        fullCents = Math.round(fullCents * (1 - appliedPromo.discount));
      }
    }

    var payload = {
      propertyId: PROPERTY_ID,
      ratePlanId: selectedOffer.ratePlanId,
      arrival: searchParams.arrival,
      departure: searchParams.departure,
      adults: parseInt(searchParams.adults),
      children: parseInt(searchParams.children) || 0,
      totalAmount: fullCents / 100,
      cityTax: getCityTaxTotal(),
      upsells: upsellsList,
      currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
      booker: {
        firstName: firstName,
        lastName: lastName,
        email: email,
        phone: phone,
      },
      comment: commentParts.join(' | ').replace(/\| $/,'').trim(),
    };

    // Buchungsquelle und Kampagne aus dem Deep Link (K3, Frontend-Seite). Beide
    // Felder sind optional und fehlen ohne Deep Link ganz. Es sind Kampagnen-
    // bezeichner, keine Personendaten, deshalb haengen sie nicht am Consent.
    if (deepLink && deepLink.source) payload.bookingSource = deepLink.source;
    if (deepLink && deepLink.campaign) payload.campaign = deepLink.campaign;
    gastFelder(payload);

    // Klick-IDs mitschicken, damit der Server die Buchung der Anzeige

    // zuordnen kann. Ohne Einwilligung liefert tracking() null und das

    // Feld entfaellt, der Server sieht dann nichts und tut nichts.

    try {

      var klickIds = window.amMeta && window.amMeta.tracking();

      if (klickIds) { payload.tracking = klickIds; }

    } catch (e) { /* nie die Buchung brechen */ }


    // Der Weg ueber den Zahlungslink: erst reservieren, dann zur Zahlungsseite.
    function buchen() {
      confirmBtn.disabled = true;
      confirmBtn.innerHTML = '<span class="spinner-inline"></span> ' + (window.t ? window.t('booking.processing') : 'Wird verarbeitet...');
      // Show progress updates
      var progressMsgs = [
        window.t ? window.t('booking.processing') : 'Reservierung wird erstellt...',
        'Zahlungslink wird generiert...',
        'Fast fertig...'
      ];
      var progressIdx = 0;
      var progressTimer = setInterval(function () {
        progressIdx++;
        if (progressIdx < progressMsgs.length) {
          confirmBtn.innerHTML = '<span class="spinner-inline"></span> ' + progressMsgs[progressIdx];
        }
      }, 5000);

      fetch(API_BASE + '/api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        mode: 'cors',
      })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        clearInterval(progressTimer);
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = confirmBtnHtml();

        if (data.success) {
          buchungGesendet = true;
          var finalTotal = fullCents / 100;
          var confirmedData = {
            booking_id: data.confirmationId || '',
            reservation_id: data.reservationId || '',
            total_price: finalTotal,
            currency: selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
            promo_code: appliedPromo ? appliedPromo.code : '',
          };
          if (deepLink && deepLink.source) confirmedData.source = deepLink.source;
          // Aus den bestaetigten Daten (Bauplan kauf-nach-zahlung, K7): total_price
          // und currency werden hier auf data gemerkt, damit payment_completed
          // spaeter denselben Betrag traegt, ohne ihn neu zu berechnen.
          data.total_price = confirmedData.total_price;
          data.currency = confirmedData.currency;
          data.gebucht_am = new Date().getTime();
          gtmPush('booking_confirmed', confirmedData);

          guestForm.querySelector('.form-grid').style.display = 'none';
          guestForm.querySelector('.form-actions').style.display = 'none';
          var promoSection = guestForm.querySelector('.promo-code-section');
          if (promoSection) promoSection.style.display = 'none';
          var gastMount = document.getElementById('gastMount');
          if (gastMount) gastMount.hidden = true;

          if (data.paymentRequired === false) {
            showFreeBookingConfirmation(data.confirmationId, email);
          } else if (data.paymentLink) {
            goToPayment(data.paymentLink, email, data);
          } else {
            showPaymentRetry(data.confirmationId, email, data);
          }
        } else {
          gtmPush('booking_error', { error_message: data.error || 'Booking failed', step: 'confirm_booking' });
          showStatus('error', gastFehler(data.error) || serverFehler(data.error));
        }
      })
      .catch(function (err) {
        clearInterval(progressTimer);
        confirmBtn.disabled = false;
        confirmBtn.innerHTML = confirmBtnHtml();
        showStatus('error', window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.');
        console.error('Booking error:', err);
      });
    }

    if (!zahlungDrin()) { buchen(); return; }
    // In der Seite bezahlen: gebucht wird erst nach der Zahlung, der Server vergleicht die
    // gezeigte Summe mit seiner eigenen. buchen() kommt hoechstens einmal und nur, solange
    // kein Zahlversuch hinausging.
    drinGestartet = true;
    angabenMerken([firstName, lastName, email, phone]);
    window.amZahlungDrin.starten({
      behaelter: document.body, body: payload, anzeige: getPriceBreakdown().totalCents,
      sprache: gastSprache(), seite: 'start', rueckfall: buchen
    });
  });
}

// Cancel button
if (cancelBtn) {
  cancelBtn.addEventListener('click', function () {
    if (guestForm) guestForm.style.display = 'none';
    selectedOffer = null;
    kartenMarkieren(-1);
    // Abbrechen ist derselbe Schritt zurueck wie die Zurueck-Taste.
    var st = window.history && window.history.state;
    if (st && st.amBuchung === 'formular') { try { window.history.back(); } catch (e) { /* bleibt */ } }
  });
}

function showStatus(type, message) {
  if (!bookingStatus) return;
  bookingStatus.className = 'booking-status ' + type;
  bookingStatus.textContent = message;
  bookingStatus.style.display = 'block';
}

function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function escapeHtml(str) {
  if (!str) return '';
  var div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

function getOrCreatePaymentSection() {
  var paymentSection = document.getElementById('paymentStep');
  if (!paymentSection) {
    paymentSection = document.createElement('div');
    paymentSection.id = 'paymentStep';
    paymentSection.className = 'payment-step';
    guestForm.appendChild(paymentSection);
  }
  return paymentSection;
}

function showFreeBookingConfirmation(confirmationId, email) {
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentSection = getOrCreatePaymentSection();
  var html = '';
  html += '<div class="payment-step-success" style="border-left:4px solid #059669;background:#ECFDF5;">';
  html += '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#059669" stroke-width="2"><path d="M22 11.08V12a10 10 0 11-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>';
  html += '<div>';
  html += '<h4 style="color:#065F46;">' + (window.t ? window.t('booking.confirmed_title') : 'Buchung bestätigt') + ': ' + escapeHtml(confirmationId) + '</h4>';
  html += '<p style="font-size:.82rem;color:#059669;margin-top:.25rem;">' + escapeHtml(email) + '</p>';
  html += '</div>';
  html += '</div>';
  html += '<div class="payment-step-action" style="text-align:center;padding:1.5rem;">';
  html += '<p style="font-weight:500;color:var(--color-text);margin-bottom:.75rem;">' + (window.t ? window.t('booking.promo_covers_full') : 'Ihr Promo-Code deckt den vollen Betrag. Ihre Reservierung ist bestätigt!') + '</p>';
  html += '<p style="font-size:.85rem;color:var(--color-text-muted);">' + (window.t ? window.t('booking.confirmation_email') : 'Eine Bestätigungsmail wird an') + ' <strong>' + escapeHtml(email) + '</strong> ' + (window.t ? window.t('booking.sent') : 'gesendet.') + '</p>';
  html += '</div>';
  paymentSection.innerHTML = html;
  paymentSection.style.display = 'block';
  paymentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetBookingFlow() {
  selectedOffer = null;
  currentOffers = [];
  appliedPromo = null;
  selectedUpsells = {};
  gastVergessen();
  if (guestForm) guestForm.style.display = 'none';
  if (offersGrid) offersGrid.innerHTML = '';
  if (bookingSection) bookingSection.style.display = 'none';
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentStep = document.getElementById('paymentStep');
  if (paymentStep) paymentStep.remove();
  if (guestForm) {
    var formGrid = guestForm.querySelector('.form-grid');
    if (formGrid) formGrid.style.display = '';
    var formActions = guestForm.querySelector('.form-actions');
    if (formActions) formActions.style.display = '';
    var promoSec = guestForm.querySelector('.promo-code-section');
    if (promoSec) promoSec.style.display = '';
  }
  var formFields = guestForm ? guestForm.querySelectorAll('input, select, textarea') : [];
  for (var i = 0; i < formFields.length; i++) {
    if (formFields[i].type === 'checkbox') formFields[i].checked = false;
    else formFields[i].value = '';
  }
  var bb = document.getElementById('bookingBar');
  if (bb) bb.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

var zurZahlung = false;   // diese Seite hat gebucht, die Maske liegt halb ausgefuellt da

// Nach dem Schliessen des Standes. Wer erst gerade auf die Seite kam, etwa ueber den Link der
// Stornomail mit vorausgewaehlten Daten, behaelt seine Suche.
function nachZahlung() {
  if (!zurZahlung) return;
  zurZahlung = false;
  resetBookingFlow();
}

// Direkt zur Zahlung, im selben Tab (js/zahlung.js). Ohne brauchbaren Link bleibt der
// Knopf, der einen neuen Link anfordert.
function goToPayment(paymentLink, email, bookingData) {
  gtmPush('payment_initiated', { booking_id: bookingData.confirmationId });
  zurZahlung = true;
  // Fehlt das Modul (nicht geladen, alte Seite im Zwischenspeicher), geht die Zahlung vor.
  if (!window.amZahlung && /^https:\/\//.test(paymentLink || '')) {
    window.location.assign(paymentLink);
    return;
  }
  var gestartet = window.amZahlung && window.amZahlung.starten({
    res: bookingData.reservationId || '',
    buchung: bookingData.confirmationId || '',
    haus: PROPERTY_ID,
    link: paymentLink,
    betrag: bookingData.total_price,
    waehrung: bookingData.currency,
    zeit: bookingData.gebucht_am
  });
  if (!gestartet) showPaymentRetry(bookingData.confirmationId, email, bookingData);
}

function showPaymentRetry(confirmationId, email, bookingData) {
  if (bookingStatus) bookingStatus.style.display = 'none';
  var paymentSection = getOrCreatePaymentSection();

  var totalText = '';
  var pb = getPriceBreakdown();
  if (pb) {
    totalText = pb.currency + ' ' + (pb.totalCents / 100).toFixed(2);
  }

  var html = '';
  html += '<div class="payment-step-success" style="border-left:4px solid #F59E0B;background:#FFFBEB;">';
  html += '<svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="#F59E0B" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>';
  html += '<div>';
  html += '<h4 style="color:#92400E;">' + (window.t ? window.t('booking.reservation_created') : 'Reservierung erstellt') + ': ' + escapeHtml(confirmationId) + '</h4>';
  html += '<p style="font-size:.82rem;color:#DC2626;font-weight:600;margin-top:.25rem;">' + (window.t ? window.t('booking.payment_link_expired') : 'Zahlungslink konnte nicht erstellt werden. Bitte versuchen Sie es erneut.') + '</p>';
  html += '</div>';
  html += '</div>';

  html += '<div class="payment-step-action">';
  html += '<p style="font-weight:500;color:var(--color-text);margin-bottom:.75rem;">' + (window.t ? window.t('booking.payment_instruction') : 'Die Zahlung ist erforderlich, um Ihre Reservierung zu bestätigen.') + '</p>';
  if (totalText) {
    html += '<p style="font-size:1.8rem;font-weight:800;color:var(--color-primary);font-family:var(--font-heading);margin:.75rem 0;">' + escapeHtml(totalText) + '</p>';
  }
  html += '<button id="retryPaymentBtn" class="btn btn-accent btn-lg payment-btn">' + (window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen') + '</button>';
  html += '<p style="font-size:.8rem;color:var(--color-text-muted);margin-top:1rem;">' + (window.t ? window.t('booking.or_contact') : 'Oder kontaktieren Sie uns:') + ' <a href="mailto:mulin@amanthos.com" style="color:var(--color-accent);">mulin@amanthos.com</a></p>';
  html += '</div>';

  paymentSection.innerHTML = html;
  paymentSection.style.display = 'block';
  paymentSection.scrollIntoView({ behavior: 'smooth', block: 'center' });

  var retryBtn = document.getElementById('retryPaymentBtn');
  if (retryBtn) {
    retryBtn.addEventListener('click', function () {
      retryBtn.disabled = true;
      retryBtn.textContent = window.t ? window.t('booking.processing') : 'Wird verarbeitet...';

      var retryPayload = {
        bookingId: bookingData.confirmationId,
        reservationId: bookingData.reservationId || '',
        propertyId: PROPERTY_ID,
        email: email,
        totalAmount: (function () {
          if (!selectedOffer || !selectedOffer.totalGrossAmount) return 0;
          var roomCents = Math.round(selectedOffer.totalGrossAmount.amount * 100);
          var upsellCents = Math.round(getUpsellTotal() * 100);
          var fullCents = roomCents + upsellCents;
          if (appliedPromo) {
            if (appliedPromo.fixedPrice != null) { fullCents = Math.round(appliedPromo.fixedPrice * 100); }
            else { fullCents = Math.round(fullCents * (1 - appliedPromo.discount)); }
          }
          return fullCents / 100;
        })(),
        currency: selectedOffer && selectedOffer.totalGrossAmount ? selectedOffer.totalGrossAmount.currency : 'CHF',
      };

      fetch(API_BASE + '/api/payment-link', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(retryPayload),
        mode: 'cors',
      })
      .then(function (res) { return res.json(); })
      .then(function (linkData) {
        if (linkData.paymentLink) {
          goToPayment(linkData.paymentLink, email, bookingData);
        } else {
          retryBtn.disabled = false;
          retryBtn.textContent = window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen';
          showStatus('error', linkData.error || (window.t ? window.t('booking.payment_link_expired') : 'Zahlungslink konnte nicht erstellt werden.'));
        }
      })
      .catch(function () {
        retryBtn.disabled = false;
        retryBtn.textContent = window.t ? window.t('booking.retry_payment') : 'Zahlungslink erneut erstellen';
        showStatus('error', window.t ? window.t('booking.error_connection') : 'Verbindungsfehler. Bitte versuchen Sie es erneut.');
      });
    });
  }
}

// ========== ZAHLUNG IN DER SEITE (Bauplan mulin-zahlung-eingebettet) ==========
var drinGestartet = false;   // dieser Seitenaufruf hat die Zahlung geoeffnet

// Das Modul meldet booking_confirmed und payment_completed selbst, je genau einmal. Hat dieser
// Besuch gebucht, wird die Maske geleert: ein zweiter Klick soll nicht nochmals buchen.
function drinEreignis(name, daten) {
  if (name === 'booking_confirmed' && deepLink && deepLink.source) daten.source = deepLink.source;
  gtmPush(name, daten);
  if (name !== 'booking_confirmed' || !drinGestartet) return;
  buchungGesendet = true;
  resetBookingFlow();
}

function hotelKontakt() {
  var post = document.querySelector('a[href^="mailto:"]'), tel = document.querySelector('a[href^="tel:"]');
  return post && tel ? { postfach: post.textContent.trim(), telefon: tel.textContent.trim() } : null;
}

// Nie zwei Dialoge: ist aus beiden Wegen etwas offen, wartet der Stand des Zahlungslinks
// (js/zahlung.js) verborgen, bis der Dialog der neuen Zahlung zu ist.
function einDialog() {
  var alt = document.querySelector('.amz-grund'), neu = document.querySelector('.amzd-grund');
  if (!alt || (alt.style.display === 'none') === !!neu) return;
  alt.style.display = neu ? 'none' : '';
  if (!neu && alt.firstChild) alt.firstChild.focus();
}

try {
  if (window.amZahlungDrin) {
    new MutationObserver(einDialog).observe(document.body, { childList: true });
    window.amZahlungDrin.einrichten({ api: API_BASE, ereignis: drinEreignis, kontakt: hotelKontakt() });
  }
} catch (e) { /* der Zahlungslink laeuft auch ohne die Zahlung in der Seite */ }

// Stand einer offenen Zahlung nach der Rueckkehr oder beim naechsten Besuch (js/zahlung.js).
if (window.amZahlung) window.amZahlung.einrichten({ api: API_BASE, ereignis: gtmPush, zurueck: nachZahlung });

})();
