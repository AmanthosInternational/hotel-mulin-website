/*
 * Buchungsformular der Sofortbuchung, Kontrakt K5 des Bauplans mulin-sofortbuchung
 * (2026-11-18). Rumpf aus Segment 0, Logik aus Segment 10. DOM, ES5.
 *
 *   window.amSofortBuchen.oeffnen(behaelter, auswahl)
 *     auswahl und gast in der Form aus dem verbindlichen Kopf von js/sofort-kern.js:
 *     auswahl { angebot, offer, anreise, abreise, erwachsene, kinder },
 *     gast { vorname, nachname, email, telefon }.
 *     zeigt unter der gewaehlten Karte das Formular (Vorname, Nachname, E-Mail;
 *     Telefon freiwillig wie in booking.js) und den Endpreis aus amSofort.gesamt().
 *     Beim Absenden: amSofort.pruefeGast, amMeta.event('begin_checkout', ...),
 *     POST /api/bookings mit amSofort.buchungsBody.
 *     201: amMeta.event('booking_confirmed', ...), dann window.location auf
 *          amSofort.zahlungsZiel(antwort); immer window.location, kein Popup.
 *     409 oder 429: Hinweis mit Telefon und Postfach des Hauses.
 *     Fehler: Hinweis und Verweis auf die Buchungsmaske.
 *   Meta nur ueber amMeta.event, kein Kaufereignis vor der Zahlung.
 *   antwort fuer zahlungsZiel ist der JSON-Body der 201-Antwort (wie data in booking.js).
 *   Erneutes oeffnen im selben Behaelter ersetzt das Formular, getippte Angaben bleiben
 *   (K6). Gaestefelder gehen nur in den Body, nie in Konsole, Plausible oder Meta-Ereignis.
 *   K6 (Segment 11): Stornosatz der gewaehlten Rate (amSofort.storno) unter dem Preis,
 *   Zeile Fragen mit dem Telefon aus KONTAKT; Plausible sofort_formular (erster Fokus je
 *   Seitenaufruf), sofort_absenden, sofort_gebucht (step die Rate) und sofort_fehler.
 *   Befund R8 (14.12.2026): ungueltige Felder tragen aria-invalid und einen Fehlertext am
 *   Feld (aria-describedby), der Fokus springt auf das erste ungueltige Feld und holt es in
 *   die Ansicht; dieser Fokus zaehlt nicht als sofort_formular. Hinweise unter dem Knopf
 *   werden in die Ansicht geholt, damit kein Banner sie verdeckt.
 *   Bauplan mulin-gaestecode (K4): traegt das gewaehlte Angebot das Feld gast, stehen der
 *   Hinweis und das Kaestchen zum Newsletter aus js/gast-code.js ueber dem Knopf, und der
 *   Body bekommt newsletter (der Haken dieses Formulars) und einen gemerkten gastcode.
 *   Ohne das Feld bleibt das Formular, wie es war.
 *   Bauplan mulin-zahlung-eingebettet: traegt auswahl.zahlung den Wert, den js/zahlung-drin.js
 *   verlangt, zahlt der Gast in der Seite; jeder Rueckfall nimmt den Weg oben.
 * Stil: ES5 (var, keine Arrow-Functions), wie booking.js.
 */
(function () {
'use strict';

if (typeof window === 'undefined') { return; }

// Wie booking.js; tests/dev-server.py schreibt genau diese Zeile auf gleiche Origin um.
var API_BASE = window.HOTELMULIN_API_BASE || 'https://amanthos-website-api.onrender.com';

// Oeffentliche Angaben des Hauses, wie im Kontaktblock von index.html.
var KONTAKT = { telefon: '+41 41 562 76 62', tel: '+41415627662', postfach: 'mulin@amanthos.com' };

var TEXT = {
  titel: 'Ihre Angaben',
  preis: 'Gesamtpreis ',
  preisZusatz: ', inklusive MWST und Kurtaxe',
  // Wie am letzten Knopf der Hauptstrecke (booking.pay_hint, pay_continue).
  zahlung: 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ohne Zahlung verfällt die Reservierung nach {frist} Minuten.',
  sprache: 'Die Zahlungsseite erscheint in der Sprache Ihres Browsers, Sie können sie dort umstellen.',
  // Zahlung in der Seite: vor der Zahlung gibt es keine Reservierung.
  zahlungDrin: 'Sie bezahlen jetzt den vollen Betrag per Karte oder Twint. Ihre Buchung entsteht erst mit der erfolgreichen Zahlung.',
  gebucht: 'Ihr Zimmer ist gebucht',
  agb: 'Es gelten unsere Allgemeinen Geschäftsbedingungen (AGB).',
  knopf: 'Weiter zur Zahlung',
  laeuft: 'Wird gebucht ...',
  weiter: 'Weiter zur Zahlung ...',
  pflicht: 'Bitte füllen Sie Vorname, Nachname und eine gültige E-Mail-Adresse aus.',
  belegt: 'Online ist diese Buchung gerade nicht möglich. Wir helfen Ihnen gerne direkt weiter:',
  ohneZiel: 'Ihre Reservierung ist eingegangen, die Weiterleitung zur Zahlung hat aber nicht geklappt. Bitte melden Sie sich bei uns:',
  fehler: 'Die Buchung hat leider nicht geklappt. Bitte versuchen Sie es erneut oder buchen Sie über unsere Buchungsmaske.',
  maske: 'Zur Buchungsmaske',
  oder: ' oder ',
  // T4 bis T6 und T8 aus Plan 14.3, freigegeben vom Inhaber am 25.11.2026.
  nonrefSatz: 'Keine kostenlose Stornierung: bei einer Stornierung wird der Aufenthalt verrechnet.',
  flexSatz: 'Kostenlos stornierbar bis ', flexEnde: ' Uhr. Danach wird der Aufenthalt verrechnet.',
  fragen: 'Fragen? Wir sind gerne für Sie da: ',
  // Fehlertexte am Feld (Befund R8).
  vornameFehlt: 'Bitte geben Sie Ihren Vornamen ein.',
  nachnameFehlt: 'Bitte geben Sie Ihren Nachnamen ein.',
  emailFehlt: 'Bitte geben Sie Ihre E-Mail-Adresse ein.',
  emailFalsch: 'Bitte prüfen Sie die E-Mail-Adresse, zum Beispiel name@beispiel.ch.'
};
var MONATE = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober',
  'November', 'Dezember'];
var frueher = [];  // { b: Behaelter, f: Felder } je Behaelter, damit Angaben ein oeffnen ueberleben
var fokusGezaehlt = false;
var autoFokus = false;  // Fokus durch die Pruefung, kein Feldfokus des Gastes
var formNr = 0;         // eindeutige ids der Fehlertexte je geoeffnetem Formular
// Seitenweit (Befund E1): 'laeuft' waehrend des POST, nach 201 'weiter' oder 'eingegangen',
// nach einer Zahlung in der Seite 'gebucht';
// jedes neu geoeffnete Formular uebernimmt die Sperre, die Antwort gilt dem zuletzt geoeffneten.
var sperre = null, aktiv = null;

var FELDER = [
  { name: 'vorname', label: 'Vorname *', typ: 'text', auto: 'given-name', pflicht: true },
  { name: 'nachname', label: 'Nachname *', typ: 'text', auto: 'family-name', pflicht: true },
  { name: 'email', label: 'E-Mail *', typ: 'email', auto: 'email', pflicht: true },
  { name: 'telefon', label: 'Telefon (freiwillig)', typ: 'tel', auto: 'tel', pflicht: false }
];

// Lande-Adresse, beim Laden gemerkt: daraus kommen bookingSource, campaign, kampagne.
var LANDE_SUCHE = String((window.location && window.location.search) || '');
// Nach Ablehnung, Zurueck oder Neuladen: Auswahl und Angaben der letzten Zahlung in der Seite.
var wieder = null;
try { wieder = window.amZahlungAngaben.holen('sofort'); } catch (e) { /* ohne die Datei beginnt der Gast neu */ }
if (wieder && wieder.auswahl.suche) { LANDE_SUCHE = '?' + wieder.auswahl.suche; }

function el(tag, klasse, text) {
  var e = document.createElement(tag);
  if (klasse) { e.setAttribute('class', klasse); }
  if (text) { e.appendChild(document.createTextNode(text)); }
  return e;
}

function leeren(e) { while (e.firstChild) { e.removeChild(e.firstChild); } }

function verweis(href, text) { var a = el('a', '', text); a.setAttribute('href', href); return a; }

function betrag(x) { return 'CHF ' + (Math.round(Number(x) * 100) / 100).toFixed(2); }

// Das Modul entscheidet allein, aus dem Feld zahlung der Angebotsantwort.
function zahlungDrin(auswahl) { return !!window.amZahlungDrin && window.amZahlungDrin.moeglich(auswahl); }

// Die Frist kommt aus js/zahlung.js wie auf der Hauptstrecke, ohne das Modul 90 Minuten.
function zahlungText(auswahl) {
  if (zahlungDrin(auswahl)) { return TEXT.zahlungDrin; }
  var frist = (window.amZahlung && window.amZahlung.FRIST_MIN) || 90;
  return TEXT.zahlung.replace('{frist}', String(frist)) + ' ' + TEXT.sprache;
}

function paar(k, v) { return k + '=' + encodeURIComponent(v); }

function zaehle(name, angebot, step) {
  try { window.plausible(name, { props: { angebot: angebot, step: step } }); } catch (e) { /* Messung bricht nie */ }
}

// T4 oder T5 der gewaehlten Rate, im Zweifel T4; Frist aus den Stellen von dueDateTime.
function stornoSatz(s) {
  if (!s || s.art !== 'flexibel') { return TEXT.nonrefSatz; }
  var t = s.frist.split('-');
  return TEXT.flexSatz + Number(t[2]) + '. ' + MONATE[t[1] - 1] + ' ' + t[0] + ', ' + s.zeit + TEXT.flexEnde;
}

// Deep Link in die Buchungsmaske der Startseite mit derselben Auswahl; die UTM-Werte
// der Lande-Adresse reisen mit, damit die Quelle der Buchung erhalten bleibt.
function maskenLink(a) {
  if (!a || !a.anreise || !a.abreise) { return '/#booking'; }
  var teile = [paar('arrival', a.anreise), paar('departure', a.abreise),
    paar('adults', a.erwachsene || 2), paar('children', a.kinder || 0)];
  if (a.angebot && a.angebot.room) { teile.push(paar('room', a.angebot.room)); }
  if (a.angebot && a.angebot.rate) { teile.push(paar('rate', a.angebot.rate)); }
  LANDE_SUCHE.replace(/^\?/, '').split('&').forEach(function (t) {
    if (/^utm_(source|medium|campaign)=/.test(t)) { teile.push(t); }
  });
  return '/?' + teile.join('&') + '#booking';
}

function herkunft() {
  try { if (window.amDeepLink) { return window.amDeepLink.parse(LANDE_SUCHE, { today: new Date() }); } }
  catch (e) { /* ohne Herkunft buchen */ }
  return { search: null, preselect: null, source: null, campaign: null, google: null };
}

// null ohne Einwilligung; buchungsBody laesst den Schluessel dann weg (K5).
function tracking() {
  try { return (window.amMeta && window.amMeta.tracking && window.amMeta.tracking()) || null; }
  catch (e) { return null; }
}

function metaEreignis(name, daten) {
  try { if (window.amMeta && window.amMeta.event) { window.amMeta.event(name, daten); } }
  catch (e) { /* Messung bricht nie die Buchung */ }
}

// In die Ansicht holen, wo der Browser es kann; Mitte, damit ein Banner am Rand nichts verdeckt.
function zeigen(e) {
  try { if (e && e.scrollIntoView) { e.scrollIntoView({ block: 'center' }); } } catch (x) { /* nur Komfort */ }
}

// Bausteine zum Gaestecode nur, wenn das Angebot das Feld gast traegt (das Backend setzt
// es, solange der Dienst laeuft) und js/gast-code.js geladen ist.
function gastBaustein(auswahl) {
  try {
    var o = auswahl && auswahl.offer;
    return (window.amGastcode && o && typeof o.gast === 'boolean') ? window.amGastcode : null;
  } catch (e) { return null; }
}

function melden(hinweis, text, maske, kontakt) {
  leeren(hinweis);
  hinweis.appendChild(document.createTextNode(text));
  if (kontakt) {
    hinweis.appendChild(document.createTextNode(' '));
    hinweis.appendChild(verweis('tel:' + KONTAKT.tel, KONTAKT.telefon));
    hinweis.appendChild(document.createTextNode(TEXT.oder));
    hinweis.appendChild(verweis('mailto:' + KONTAKT.postfach, KONTAKT.postfach));
  }
  if (maske) {
    hinweis.appendChild(document.createTextNode(' '));
    hinweis.appendChild(verweis(maske, TEXT.maske));
  }
  hinweis.hidden = false;
  zeigen(hinweis);
}

function oeffnen(behaelter, auswahl) {
  if (!behaelter) { return; }
  leeren(behaelter);
  var hinweis = el('p', 'sofort-buchen-hinweis');
  hinweis.setAttribute('role', 'alert');
  hinweis.hidden = true;
  var preis;
  try { preis = window.amSofort.gesamt(auswahl.offer, auswahl.erwachsene, auswahl.kinder); }
  catch (e) {
    behaelter.appendChild(hinweis);
    return melden(hinweis, TEXT.fehler, maskenLink(auswahl));
  }

  var form = el('form', 'sofort-buchen');
  form.setAttribute('novalidate', '');
  form.appendChild(el('h3', 'sofort-buchen-titel', TEXT.titel));
  var felder = {};
  var s = null, id = auswahl.angebot && auswahl.angebot.id, alt = null;
  try { s = window.amSofort.storno(auswahl.offer, new Date()); } catch (e) { s = null; }
  var rate = s && s.art === 'flexibel' ? 'flexibel' : 'nicht_erstattbar';
  function fokus() { if (!autoFokus && !fokusGezaehlt) { fokusGezaehlt = true; zaehle('sofort_formular', id, rate); } }
  var nr = ++formNr, meldungen = {};
  for (var i = 0; i < frueher.length; i++) { if (frueher[i].b === behaelter) { alt = frueher[i]; } }
  FELDER.forEach(function (f) {
    var label = el('label', 'sofort-buchen-feld', f.label);
    var input = document.createElement('input');
    input.setAttribute('type', f.typ);
    input.setAttribute('name', f.name);
    input.setAttribute('autocomplete', f.auto);
    if (f.pflicht) { input.setAttribute('required', ''); }
    if (alt && alt.f[f.name]) { input.value = alt.f[f.name].value || ''; }
    else if (wieder && typeof wieder.gast[f.name] === 'string') { input.value = wieder.gast[f.name]; }
    input.addEventListener('focus', fokus);
    label.appendChild(input);
    var meldung = el('span', 'sofort-buchen-feldfehler');
    meldung.setAttribute('id', 'sofort-buchen-' + nr + '-' + f.name + '-fehler');
    meldung.hidden = true;
    input.setAttribute('aria-describedby', meldung.getAttribute('id'));
    input.addEventListener('input', function () { feldOk(input, meldung); });
    label.appendChild(meldung);
    form.appendChild(label);
    felder[f.name] = input;
    meldungen[f.name] = meldung;
  });
  if (alt) { alt.f = felder; } else { frueher.push({ b: behaelter, f: felder }); }
  form.appendChild(el('p', 'sofort-buchen-preis', TEXT.preis + betrag(preis.gesamt) + TEXT.preisZusatz));
  form.appendChild(el('p', 'sofort-buchen-storno', stornoSatz(s)));
  form.appendChild(el('p', 'sofort-buchen-zahlung', zahlungText(auswahl)));
  // Neuer Tab, damit die Angaben im Formular stehen bleiben.
  var agb = el('a', '', TEXT.agb), agbZeile = el('p', 'sofort-buchen-zahlung');
  agb.href = './agb.html'; agb.target = '_blank'; agb.rel = 'noopener';
  agbZeile.appendChild(agb);
  form.appendChild(agbZeile);
  // Ein neues Kaestchen ist nie angekreuzt, auch nicht nach erneutem oeffnen.
  var baustein = gastBaustein(auswahl), haken = null;
  if (baustein) {
    try {
      var gastHinweis = el('div', 'sofort-buchen-gast'), gastKaestchen = el('div', 'sofort-buchen-gast');
      baustein.hinweis(gastHinweis, 'de');
      haken = baustein.kaestchen(gastKaestchen, 'de');
      form.appendChild(gastHinweis);
      form.appendChild(gastKaestchen);
    } catch (e) { baustein = null; haken = null; }
  }
  var aufschrift = TEXT.knopf + ' · ' + betrag(preis.gesamt);
  var knopf = el('button', 'sofort-buchen-knopf', aufschrift);
  knopf.setAttribute('type', 'submit');
  form.appendChild(knopf);
  form.appendChild(hinweis);
  var fragen = el('p', 'sofort-buchen-fragen', TEXT.fragen);
  fragen.appendChild(verweis('tel:' + KONTAKT.tel, KONTAKT.telefon));
  form.appendChild(fragen);
  behaelter.appendChild(form);

  // dies.zu bleibt nach 409 und 429 gesetzt: dieses Formular versucht es nicht nochmals.
  var dies = aktiv = { knopf: knopf, hinweis: hinweis, auswahl: auswahl, aufschrift: aufschrift, zu: false };
  if (sperre) { knopf.disabled = true; knopf.textContent = TEXT[sperre] || aufschrift; }
  if (sperre === 'eingegangen') { melden(hinweis, TEXT.ohneZiel, null, true); }
  function aufAktiv() { dies = aktiv; knopf = dies.knopf; hinweis = dies.hinweis; auswahl = dies.auswahl; }

  function fehlschlag() {
    aufAktiv(); sperre = null; dies.zu = false;
    knopf.disabled = false;
    knopf.textContent = dies.aufschrift;
    zaehle('sofort_fehler', id, 'fehler');
    melden(hinweis, TEXT.fehler, maskenLink(auswahl));
  }

  function antwort(status, daten, body) {
    aufAktiv();
    if (status === 201) {
      metaEreignis('booking_confirmed', {});
      zaehle('sofort_gebucht', id, rate);
      var ziel = null;
      try { ziel = window.amSofort.zahlungsZiel(daten); } catch (e) { ziel = null; }
      sperre = ziel ? 'weiter' : 'eingegangen';
      // Guard: navigiert wird nur auf ein Ziel, das der Kern geprueft hat (https,
      // Adyen-Host), nie auf den rohen Link; sonst Kontakt statt Zahlungsschritt.
      if (!ziel) {
        zaehle('sofort_fehler', id, 'ohne_ziel');
        knopf.textContent = dies.aufschrift;
        return melden(hinweis, TEXT.ohneZiel, null, true);
      }
      knopf.textContent = TEXT.weiter;
      zahlungMerken(ziel, daten, body);
      window.location.href = ziel;
      return;
    }
    if (status === 409 || status === 429) {
      sperre = null; dies.zu = true;
      zaehle('sofort_fehler', id, String(status));
      knopf.textContent = dies.aufschrift;
      return melden(hinweis, TEXT.belegt, null, true);
    }
    fehlschlag();
  }

  function feldOk(input, meldung) {
    input.removeAttribute('aria-invalid');
    meldung.hidden = true;
    leeren(meldung);
  }

  function feldText(name, wert) {
    if (name === 'email') { return wert ? TEXT.emailFalsch : TEXT.emailFehlt; }
    return name === 'vorname' ? TEXT.vornameFehlt : TEXT.nachnameFehlt;
  }

  function absenden() {
    var gast = {};
    FELDER.forEach(function (f) {
      gast[f.name] = String(felder[f.name].value || '').replace(/^\s+|\s+$/g, '');
    });
    var pruefung = window.amSofort.pruefeGast(gast);
    var fehler = (pruefung && pruefung.fehler) || [];
    var erstes = null;
    FELDER.forEach(function (f) {
      var input = felder[f.name], meldung = meldungen[f.name];
      if (fehler.indexOf(f.name) >= 0) {
        input.setAttribute('aria-invalid', 'true');
        leeren(meldung);
        meldung.appendChild(document.createTextNode(feldText(f.name, gast[f.name])));
        meldung.hidden = false;
        if (!erstes) { erstes = input; }
      } else { feldOk(input, meldung); }
    });
    if (!pruefung || !pruefung.gueltig) {
      zaehle('sofort_fehler', id, 'pflicht');
      melden(hinweis, TEXT.pflicht);
      if (erstes) {
        zeigen(erstes);
        autoFokus = true;
        try { erstes.focus(); } catch (x) { /* ohne Fokus bleibt der Fehler am Feld sichtbar */ }
        autoFokus = false;
      }
      return;
    }

    var body = window.amSofort.buchungsBody(auswahl, gast, herkunft(), tracking());
    if (baustein) {
      if (haken) { body.newsletter = haken.checked === true; }
      try { if (baustein.felder().gastcode) { body.gastcode = baustein.felder().gastcode; } }
      catch (e) { /* ohne Code buchen */ }
    }
    hinweis.hidden = true;
    metaEreignis('begin_checkout', { total_price: preis.gesamt, currency: 'CHF' });
    zaehle('sofort_absenden', id, rate);
    if (!zahlungDrin(auswahl)) { return buchen(body); }
    try {
      window.amZahlungAngaben.merken('sofort', { angebot: id, tag: auswahl.anreise, rate: auswahl.offer.ratePlanId,
        suche: window.amZahlungAngaben.kampagne(LANDE_SUCHE) }, gast);
    } catch (e) { /* ohne Merken zahlen */ }
    // Der Server vergleicht die gezeigte Summe mit seiner eigenen. buchen kommt hoechstens
    // einmal und nur, solange kein Zahlversuch hinausging.
    window.amZahlungDrin.starten({ behaelter: document.body, body: body, anzeige: Math.round(preis.gesamt * 100),
      sprache: 'de', seite: 'sofort', ereignis: drinEreignis, rueckfall: function () { buchen(body); } });
  }

  // Der Weg ueber den Zahlungslink: erst reservieren, dann zur Zahlungsseite.
  function buchen(body) {
    dies.zu = true; sperre = 'laeuft';
    knopf.disabled = true;
    knopf.textContent = TEXT.laeuft;
    fetch(API_BASE + '/api/bookings', { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), mode: 'cors' })
      .then(function (res) {
        return res.json().then(function (d) { return [res.status, d]; }, function () { return [res.status, null]; });
      })
      .then(function (r) { antwort(r[0], r[1], body); }, fehlschlag);
  }

  // Das Modul meldet booking_confirmed und payment_completed selbst, je genau einmal. Danach
  // bleibt das Formular zu: ein zweiter Klick soll nicht nochmals buchen.
  function drinEreignis(name, daten) {
    drinMessen(name, daten, id);
    if (name !== 'booking_confirmed') { return; }
    zaehle('sofort_gebucht', id, rate);
    aufAktiv(); dies.zu = true; sperre = 'gebucht';
    knopf.disabled = true;
    knopf.textContent = TEXT.gebucht;
  }

  form.addEventListener('submit', function (ev) {
    if (ev && ev.preventDefault) { ev.preventDefault(); }
    if (dies.zu || sperre) { return; }
    try { absenden(); } catch (e) { fehlschlag(); }
  });
}

// Offene Zahlung merken (js/zahlung.js), damit "Zurueck" und der naechste Besuch ihren
// Stand zeigen. Nur Nummern, Link und Betrag; ohne das Modul geht es direkt zur Zahlung.
function zahlungMerken(ziel, daten, body) {
  try {
    window.amZahlung.merken({ res: daten.reservationId, buchung: daten.confirmationId, haus: body.propertyId,
      link: ziel, betrag: body.totalAmount, waehrung: body.currency });
  } catch (e) { /* die Zahlung geht vor */ }
}

// Nach dem Schliessen des Standes ist das Formular wieder frei.
function freigeben() {
  sperre = null;
  if (!aktiv) { return; }
  aktiv.zu = false;
  aktiv.knopf.disabled = false;
  aktiv.knopf.textContent = aktiv.aufschrift;
}

window.amSofortBuchen = { oeffnen: oeffnen };

// Die Schritte der Zahlung zaehlt Plausible, Buchung und Kauf gehen wie heute an Meta.
function drinMessen(name, daten, angebot) {
  if (/^zahlung_drin_/.test(name)) { zaehle(name, angebot, daten.step); } else { metaEreignis(name, daten); }
}
// Zurueck von der Bank oder beim naechsten Besuch gibt es kein Formular, das die Buchung zaehlt. Das
// Modul meldet an Formular oder Seite, nie an beide; Angebot und Rate kennt die Seite hier nicht mehr.
function drinSeite(name, daten) {
  drinMessen(name, daten);
  if (name === 'booking_confirmed') { zaehle('sofort_gebucht'); }
}

// Nie zwei Dialoge, wie booking.js: ist aus beiden Wegen etwas offen, wartet der Stand des
// Zahlungslinks verborgen, bis der Dialog der neuen Zahlung zu ist.
function einDialog() {
  var alt = document.querySelector('.amz-grund'), neu = document.querySelector('.amzd-grund');
  if (!alt || (alt.style.display === 'none') === !!neu) { return; }
  alt.style.display = neu ? 'none' : '';
  if (!neu && alt.firstChild) { alt.firstChild.focus(); }
}

try {
  if (window.amZahlungDrin) {
    new MutationObserver(einDialog).observe(document.body, { childList: true });
    window.amZahlungDrin.einrichten({ api: API_BASE, ereignis: drinSeite, kontakt: KONTAKT });
  }
} catch (e) { /* der Zahlungslink laeuft auch ohne die Zahlung in der Seite */ }

try { window.amZahlung.einrichten({ api: API_BASE, ereignis: metaEreignis, zurueck: freigeben }); }
catch (e) { /* ohne das Modul bleibt die Seite, wie sie ist */ }

})();
