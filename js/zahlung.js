/*
 * Bezahlschritt nach der Buchung (window.amZahlung): leitet im selben Tab zur
 * Zahlungsseite, merkt sich die offene Reservierung und zeigt nach der Rueckkehr, nach
 * "Zurueck" und beim naechsten Besuch ihren Stand mit einem Knopf zum erneuten Zahlen.
 *
 * Im Speicher des Browsers stehen nur Nummern, Link, Betrag und Zeitpunkt, nie Angaben
 * zur Person. Der Kauf zaehlt auf dem Server; payment_completed feuert hier hoechstens
 * einmal je Buchung.
 *
 * Der Block "konfiguration" ist je Website verschieden, ab "kern" ist die Datei in allen
 * drei Website-Repos byte-gleich. Stil: ES5, wie booking.js.
 */
(function () {
'use strict';

// >>> konfiguration
var KONFIG = {
  kontakt: 'mulin@amanthos.com',
  texte: {
    de: {
      titel_weiterleitung: 'Weiter zur Zahlung',
      text_weiterleitung: 'Sie werden zur sicheren Zahlungsseite weitergeleitet. Ihre Reservierung ist erst mit der Zahlung bestätigt.',
      titel_pruefung: 'Wir prüfen Ihre Zahlung',
      text_pruefung: 'Das dauert meist nur einen Moment.',
      titel_offen: 'Ihre Reservierung ist noch nicht bezahlt',
      text_offen: 'Bitte bezahlen Sie bis {zeit}. Ohne Zahlung wird die Reservierung {frist} Minuten nach der Buchung automatisch storniert.',
      hinweis_offen: 'Falls Sie gerade bezahlt haben, kann die Verarbeitung einen Moment dauern.',
      hinweis_fehler: 'Der Stand liess sich gerade nicht abfragen. Bitte versuchen Sie es erneut oder schreiben Sie uns.',
      titel_storno_frage: 'Reservierung wirklich stornieren?',
      text_storno_frage: 'Falls Sie gerade bezahlt haben, stornieren Sie bitte nicht. Es kann einen Moment dauern, bis Ihre Zahlung hier erscheint.',
      titel_storno_laeuft: 'Reservierung wird storniert',
      text_storno_laeuft: 'Bitte einen Moment Geduld, das kann bis zu einer Minute dauern.',
      titel_abgelaufen: 'Die Zahlungsfrist ist abgelaufen',
      text_abgelaufen: 'Haben Sie bezahlt? Dann erhalten Sie die Bestätigung per E-Mail. Ohne Zahlung wird die Reservierung storniert, und Sie können jederzeit neu buchen.',
      titel_bezahlt: 'Zahlung erfolgreich',
      text_bezahlt: 'Vielen Dank, Ihre Reservierung ist bestätigt. Die Bestätigung erhalten Sie per E-Mail.',
      titel_storniert: 'Reservierung storniert',
      text_storniert: 'Die Reservierung ist storniert. Sie können jederzeit neu buchen. Falls Sie bereits bezahlt haben, schreiben Sie uns bitte.',
      titel_dank: 'Vielen Dank',
      text_dank: 'Sobald Ihre Zahlung bei uns eingegangen ist, erhalten Sie die Bestätigung per E-Mail. Das kann bis zu zwei Stunden dauern.',
      nummer: 'Reservierung',
      knopf_zahlen: 'Jetzt bezahlen',
      knopf_pruefen: 'Status prüfen',
      knopf_storno: 'Reservierung stornieren',
      knopf_zurueck: 'Zurück',
      knopf_storno_ja: 'Ich habe nicht bezahlt, stornieren',
      knopf_neu: 'Neu suchen',
      knopf_fertig: 'Schliessen',
      fragen: 'Fragen? Schreiben Sie uns:'
    },
    en: {
      titel_weiterleitung: 'Continue to payment',
      text_weiterleitung: 'We are taking you to the secure payment page. Your reservation is only confirmed once it is paid.',
      titel_pruefung: 'Checking your payment',
      text_pruefung: 'This usually takes only a moment.',
      titel_offen: 'Your reservation is not paid yet',
      text_offen: 'Please pay by {zeit}. Without payment the reservation is cancelled automatically {frist} minutes after booking.',
      hinweis_offen: 'If you have just paid, processing may take a moment.',
      hinweis_fehler: 'We could not check the status right now. Please try again or write to us.',
      titel_storno_frage: 'Really cancel the reservation?',
      text_storno_frage: 'If you have just paid, please do not cancel. It can take a moment until your payment shows up here.',
      titel_storno_laeuft: 'Cancelling your reservation',
      text_storno_laeuft: 'Please wait, this can take up to a minute.',
      titel_abgelaufen: 'The time to pay has run out',
      text_abgelaufen: 'Have you paid? Then you will receive the confirmation by email. Without payment the reservation is cancelled, and you can book again at any time.',
      titel_bezahlt: 'Payment successful',
      text_bezahlt: 'Thank you, your reservation is confirmed. You will receive the confirmation by email.',
      titel_storniert: 'Reservation cancelled',
      text_storniert: 'The reservation is cancelled. You can book again at any time. If you have already paid, please write to us.',
      titel_dank: 'Thank you',
      text_dank: 'As soon as we have received your payment, you will get the confirmation by email. This can take up to two hours.',
      nummer: 'Reservation',
      knopf_zahlen: 'Pay now',
      knopf_pruefen: 'Check status',
      knopf_storno: 'Cancel reservation',
      knopf_zurueck: 'Back',
      knopf_storno_ja: 'I have not paid, cancel',
      knopf_neu: 'Search again',
      knopf_fertig: 'Close',
      fragen: 'Questions? Write to us:'
    }
  }
};

// >>> kern
var SCHLUESSEL = 'amZahlung.v1';
var FELDER = ['v', 'res', 'buchung', 'haus', 'link', 'betrag', 'waehrung', 'sprache', 'zeit', 'gemeldet'];
var HOSTS = ['eu.adyen.link', 'checkout.adyen.com', 'checkoutshopper-live.adyen.com'];
var FRIST_MIN = 90;            // danach storniert der Server, steht so im Text
var ZAHLBAR_MIN = 85;          // so lange bieten wir die Zahlung an, Abstand zum Storno
var ABFRAGE_MS = 10000;        // Mindestabstand, der Server begrenzt die Anfragen je Minute
var RUECKKEHR_VERSUCHE = 12;
var HALTBAR_H = 24;
var WARTE_MS = 60000;          // laenger warten wir auf keine Antwort, ein Storno braucht rund 30 Sekunden
var MINUTE_MS = 60000;

// Je Ansicht: Knoepfe, Schliessen erlaubt, Reservierungsnummer und Kontakt zeigen, Farbe.
var ANSICHTEN = {
  weiterleitung: { knoepfe: ['zahlen'], zu: false, nummer: true, farbe: '#B45309' },
  pruefung: { knoepfe: [], zu: true, nummer: true, farbe: '#B45309' },
  offen: { knoepfe: ['zahlen', 'pruefen', 'storno'], zu: true, nummer: true, kontakt: true, farbe: '#B45309' },
  storno_frage: { knoepfe: ['zurueck', 'storno_ja'], zu: true, nummer: true, farbe: '#B91C1C' },
  storno_laeuft: { knoepfe: [], zu: false, nummer: true, farbe: '#B45309' },
  abgelaufen: { knoepfe: ['neu'], zu: true, nummer: true, kontakt: true, farbe: '#B91C1C' },
  bezahlt: { knoepfe: ['fertig'], zu: true, nummer: true, farbe: '#047857' },
  storniert: { knoepfe: ['neu'], zu: true, nummer: true, kontakt: true, farbe: '#B91C1C' },
  dank: { knoepfe: ['fertig'], zu: true, kontakt: true, farbe: '#047857' }
};

var STIL = '.amz-grund{position:fixed;top:0;right:0;bottom:0;left:0;z-index:100000;display:flex;padding:16px;overflow:auto;background:rgba(0,0,0,.55)}' +
  '.amz{position:relative;box-sizing:border-box;width:100%;max-width:440px;margin:auto;padding:28px 24px 24px;background:#fff;color:#2C2C2C;border-top:6px solid #B45309;border-radius:12px;font-family:var(--font-body,sans-serif);text-align:center;outline:none}' +
  '.amz h2{margin:0 24px 12px;font-size:1.35rem;line-height:1.3;color:#2C2C2C;font-family:var(--font-heading,inherit)}' +
  '.amz p{margin:0 0 12px;font-size:1rem;line-height:1.5;color:#2C2C2C}' +
  '.amz .amz-klein{font-size:.875rem;color:#595959;overflow-wrap:anywhere}.amz .amz-klein a{color:inherit;text-decoration:underline}' +
  '.amz button{display:block;box-sizing:border-box;width:100%;min-height:48px;margin:0 0 10px;padding:10px 16px;border:1px solid #767676;border-radius:8px;background:#fff;color:#2C2C2C;font:inherit;font-weight:600;cursor:pointer}' +
  '.amz button.amz-haupt{min-height:54px;border-color:transparent;background:var(--color-primary,#2C2C2C);color:#fff;font-size:1.1rem}' +
  '.amz button.amz-storno{min-height:44px;margin-bottom:12px;border-color:transparent;color:#B91C1C;font-weight:400;text-decoration:underline}' +
  '.amz button.amz-zu{position:absolute;top:6px;right:6px;width:44px;min-height:44px;margin:0;padding:0;border:0;background:transparent;font-size:1.6rem;font-weight:400;line-height:1}' +
  '.amz button:focus-visible,.amz a:focus-visible{outline:3px solid #1D4ED8;outline-offset:2px}';

var haken = null;         // { api, ereignis, zurueck } aus einrichten()
var stand = null;         // offene Reservierung dieser Seite, auch wenn der Speicher gesperrt ist
var grund = null;         // Dialog im Dokument
var vorherFokus = null;
var uhr = null;           // der eine laufende Timer (Abfrage oder Fristende)
var nachUhr = null;       // stille Abfrage nach der Rueckkehr, waehrend "offen" schon steht
var lauf = 0;             // macht Antworten auf ueberholte Abfragen wirkungslos
var letzteAbfrage = null;
var hierGestartet = false;

function jetzt() { return new Date().getTime(); }

function ziel(link) {
  if (typeof link !== 'string' || !link) return null;
  try {
    var u = new URL(link);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    return HOSTS.indexOf(u.hostname) === -1 ? null : link;
  } catch (e) { return null; }
}

function gueltig(z) {
  if (!z || typeof z !== 'object') return false;
  var namen = Object.keys(z).sort().join();
  if (namen !== FELDER.slice().sort().join() || z.v !== 1) return false;
  function passt(wert, form) { return typeof wert === 'string' && form.test(wert); }
  return passt(z.res, /^[A-Za-z0-9-]{1,40}$/) && passt(z.buchung, /^[A-Za-z0-9-]{1,40}$/) &&
    passt(z.haus, /^[A-Z]{2,10}$/) && passt(z.waehrung, /^[A-Z]{3}$/) && passt(z.sprache, /^[a-z]{2}$/) &&
    ziel(z.link) !== null && typeof z.betrag === 'number' && isFinite(z.betrag) && z.betrag >= 0 &&
    typeof z.zeit === 'number' && z.zeit <= jetzt() + MINUTE_MS && typeof z.gemeldet === 'boolean';
}

function schreiben(z) {
  try { window.localStorage.setItem(SCHLUESSEL, JSON.stringify(z)); return true; } catch (e) { return false; }
}

function loeschen() {
  try { window.localStorage.removeItem(SCHLUESSEL); } catch (e) { /* Speicher gesperrt */ }
}

function lesen() {
  var roh = null;
  try { roh = window.localStorage.getItem(SCHLUESSEL); } catch (e) { return stand; }
  if (roh === null) return stand;
  var z = null;
  try { z = JSON.parse(roh); } catch (e2) { /* fremder Inhalt */ }
  if (gueltig(z) && jetzt() - z.zeit < HALTBAR_H * 60 * MINUTE_MS) return z;
  loeschen();
  return null;
}

// Ein zweiter Tab kann inzwischen eine andere Reservierung gemerkt haben, die bleibt stehen.
function andereGemerkt() {
  var z = lesen();
  return !!z && z.buchung !== stand.buchung;
}

function seitenSprache() {
  var s = '';
  try { s = (typeof window.getLang === 'function' && window.getLang()) || document.documentElement.lang; } catch (e) { /* egal */ }
  s = String(s || '').slice(0, 2).toLowerCase();
  return /^[a-z]{2}$/.test(s) ? s : 'en';
}

// Nimmt genau die Felder auf, die im Speicher stehen duerfen; alles Weitere faellt weg.
function zustand(d) {
  return { v: 1, res: d.res, buchung: d.buchung, haus: d.haus, link: d.link, betrag: d.betrag,
    waehrung: d.waehrung, sprache: seitenSprache(), gemeldet: false,
    // Die Frist laeuft ab der Buchung, auch wenn der Link erst spaeter kam.
    zeit: typeof d.zeit === 'number' && d.zeit < jetzt() ? d.zeit : jetzt() };
}

function merken(d) {
  stand = null;
  if (!d || ziel(d.link) === null) return false;
  var z = zustand(d);
  if (!gueltig(z)) return false;
  stand = z;
  hierGestartet = true;
  return schreiben(z);
}

function zahlbar() { return !!stand && jetzt() - stand.zeit < ZAHLBAR_MIN * MINUTE_MS; }

function zurZahlung(link) {
  zeigen('weiterleitung', link);
  window.location.assign(link);
}

function starten(d) {
  var link = d ? ziel(d.link) : null;
  if (link === null) return false;
  merken(d);
  zurZahlung(link);
  return true;
}

function text(name) {
  var sprache = stand ? stand.sprache : seitenSprache();
  var t = KONFIG.texte[sprache] || KONFIG.texte.en;
  var s = t[name].replace('{frist}', String(FRIST_MIN));
  if (s.indexOf('{zeit}') !== -1) {
    var ende = new Date(stand.zeit + ZAHLBAR_MIN * MINUTE_MS);
    s = s.replace('{zeit}', ende.toLocaleTimeString(sprache, { hour: '2-digit', minute: '2-digit' }));
  }
  return s;
}

function bauen(art, klasse, inhalt) {
  var el = document.createElement(art);
  if (klasse) el.className = klasse;
  if (inhalt) el.textContent = inhalt;
  return el;
}

function stoppen() {
  lauf += 1;
  if (uhr !== null) { clearTimeout(uhr); uhr = null; }
  if (nachUhr !== null) { clearTimeout(nachUhr); nachUhr = null; }
}

function entfernen() {
  if (!grund) return;
  if (grund.parentNode) grund.parentNode.removeChild(grund);
  grund = null;
  try { if (vorherFokus && vorherFokus.focus) vorherFokus.focus(); } catch (e) { /* Element weg */ }
}

function melden(name, daten) {
  try { if (haken && haken.ereignis) haken.ereignis(name, daten); } catch (e) { /* Messung bricht nie den Ablauf */ }
}

// Die Maske liegt nach einer Buchung noch halb ausgefuellt unter dem Dialog.
function maskeZurueck() {
  hierGestartet = false;
  try { if (haken && haken.zurueck) haken.zurueck(); } catch (e) { /* Seite ohne Maske */ }
}

function schliessen(ansicht, neu) {
  stoppen();
  entfernen();
  if (ansicht === 'abgelaufen' || ansicht === 'storniert') {
    if (!andereGemerkt()) loeschen();
    stand = null;
  }
  if (neu || hierGestartet) maskeZurueck();
}

function knopf(name, ansicht, link) {
  var k = bauen('button', name.indexOf('storno') === 0 ? 'amz-storno' : (name === 'pruefen' ? '' : 'amz-haupt'), text('knopf_' + name));
  k.type = 'button';
  k.addEventListener('click', function () {
    if (name === 'zahlen') {
      if (link) window.location.assign(link);
      else if (zahlbar()) zurZahlung(stand.link);
      else zeigen('abgelaufen');
    } else if (name === 'pruefen') { abfragen(1); }
    else if (name === 'storno') { zeigen('storno_frage'); }
    else if (name === 'storno_ja') { stornieren(); }
    else if (name === 'zurueck') { offenOderVorbei(null); }
    else { schliessen(ansicht, name === 'neu'); }
  });
  return k;
}

function tasten(e, ansicht) {
  if (e.key === 'Escape' && ANSICHTEN[ansicht].zu) { schliessen(ansicht, false); return; }
  if (e.key !== 'Tab') return;
  var ziele = grund.querySelectorAll('button, a');
  var am = document.activeElement;
  var ende = ziele[e.shiftKey ? 0 : ziele.length - 1];
  if (!ziele.length) { e.preventDefault(); return; }
  if (am === ende || am === grund.firstChild) {
    if (am === grund.firstChild && !e.shiftKey) return;
    e.preventDefault();
    ziele[e.shiftKey ? ziele.length - 1 : 0].focus();
  }
}

// `zusatz` ist bei weiterleitung der gepruefte Link, sonst der Name eines Hinweistextes.
function zeigen(ansicht, zusatz) {
  var a = ANSICHTEN[ansicht];
  stoppen();
  if (grund) { if (grund.parentNode) grund.parentNode.removeChild(grund); }
  else { vorherFokus = document.activeElement; }
  grund = bauen('div', 'amz-grund');
  grund.setAttribute('data-ansicht', ansicht);
  var dialog = bauen('div', 'amz');
  dialog.setAttribute('role', 'dialog');
  dialog.setAttribute('aria-modal', 'true');
  dialog.setAttribute('aria-labelledby', 'amzTitel');
  dialog.setAttribute('aria-describedby', 'amzText');
  dialog.tabIndex = -1;
  dialog.style.borderTopColor = a.farbe;
  grund.appendChild(dialog);
  grund.appendChild(bauen('style', '', STIL));

  var titel = bauen('h2', '', text('titel_' + ansicht));
  titel.id = 'amzTitel';
  var absatz = bauen('p', '', text('text_' + ansicht));
  absatz.id = 'amzText';
  absatz.setAttribute('aria-live', 'polite');
  dialog.appendChild(titel);
  dialog.appendChild(absatz);
  if (ansicht === 'offen') dialog.appendChild(bauen('p', 'amz-klein', text(zusatz || 'hinweis_offen')));
  if (a.nummer && stand) dialog.appendChild(bauen('p', 'amz-klein', text('nummer') + ' ' + stand.buchung));
  a.knoepfe.forEach(function (name) {
    dialog.appendChild(knopf(name, ansicht, ansicht === 'weiterleitung' ? zusatz : null));
  });
  if (a.kontakt) {
    var fragen = bauen('p', 'amz-klein', text('fragen') + ' ');
    var mail = bauen('a', '', KONFIG.kontakt);
    mail.href = 'mailto:' + KONFIG.kontakt;
    fragen.appendChild(mail);
    dialog.appendChild(fragen);
  }
  if (a.zu) {
    var zu = bauen('button', 'amz-zu', '×');
    zu.type = 'button';
    zu.setAttribute('aria-label', text('knopf_fertig'));
    zu.addEventListener('click', function () { schliessen(ansicht, false); });
    dialog.appendChild(zu);
  }
  grund.addEventListener('keydown', function (e) { tasten(e, ansicht); });
  document.body.appendChild(grund);
  dialog.focus();
}

function senden(pfad) {
  letzteAbfrage = jetzt();
  return new Promise(function (gut, schlecht) {
    var ende = setTimeout(function () { schlecht(new Error('keine Antwort')); }, WARTE_MS);
    window.fetch(haken.api + pfad, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ reservationId: stand.res, bookingId: stand.buchung }),
      mode: 'cors'
    }).then(function (res) {
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return res.json();
    }).then(function (daten) { clearTimeout(ende); gut(daten); }, function (e) { clearTimeout(ende); schlecht(e); });
  });
}

function offenOderVorbei(hinweis) {
  if (!zahlbar()) { zeigen('abgelaufen'); return; }
  zeigen('offen', hinweis);
  uhr = setTimeout(function () { zeigen('abgelaufen'); }, stand.zeit + ZAHLBAR_MIN * MINUTE_MS - jetzt());
}

function bezahlt() {
  var gemerkt = lesen();
  var schon = stand.gemeldet || (gemerkt && gemerkt.buchung === stand.buchung && gemerkt.gemeldet);
  stand.gemeldet = true;
  if (!andereGemerkt()) schreiben(stand);
  if (!schon) {
    melden('payment_completed', { booking_id: stand.buchung, total_price: stand.betrag, currency: stand.waehrung });
  }
  zeigen('bezahlt');
}

// Fragt bis zu `versuche` Mal, nie zweimal innerhalb von ABFRAGE_MS. Schon nach dem ersten
// unbezahlten Ergebnis steht "offen" mit den Knoepfen; die restlichen Fragen laufen still
// weiter und wechseln nur bei bezahlt oder storniert die Ansicht.
function abfragen(versuche) {
  if (!grund || grund.getAttribute('data-ansicht') !== 'pruefung') zeigen('pruefung');
  else stoppen();
  fragenIn(versuche, false);
}

function fragenIn(versuche, still) {
  var meiner = lauf;
  var warten = letzteAbfrage === null ? 0 : Math.max(0, letzteAbfrage + ABFRAGE_MS - jetzt());
  function weiter(rest, hinweis) {
    if (!still) offenOderVorbei(hinweis);
    if (rest > 0 && zahlbar() && grund && grund.getAttribute('data-ansicht') === 'offen') fragenIn(rest, true);
  }
  function fragen() {
    if (still) nachUhr = null; else uhr = null;
    senden('/api/check-payment').then(function (daten) {
      if (meiner !== lauf) return;
      if (daten && daten.paid === true) bezahlt();
      else if (daten && daten.reason === 'cancelled') zeigen('storniert');
      else weiter(versuche - 1, daten && daten.error ? 'hinweis_fehler' : null);
    }).catch(function () {
      if (meiner === lauf) weiter(versuche - 1, 'hinweis_fehler');
    });
  }
  if (!warten) fragen();
  else if (still) nachUhr = setTimeout(fragen, warten);
  else uhr = setTimeout(fragen, warten);
}

function stornieren() {
  zeigen('storno_laeuft');
  var meiner = lauf;
  senden('/api/cancel-booking').then(function (daten) {
    if (meiner !== lauf) return;
    if (daten && daten.cancelled === true) {
      melden('booking_cancelled_no_payment', { booking_id: stand.buchung, reservation_id: stand.res });
      zeigen('storniert');
    } else if (daten && daten.reason === 'paid') { abfragen(1); }
    else { offenOderVorbei('hinweis_fehler'); }
  }).catch(function () {
    if (meiner === lauf) offenOderVorbei('hinweis_fehler');
  });
}

function parameterWeg() {
  var da = /[?&]payment=return(?=&|$)/.test(window.location.search);
  if (!da) return false;
  try {
    var rest = window.location.search.replace(/^\?/, '').split('&').filter(function (p) { return p !== 'payment=return'; }).join('&');
    window.history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash);
  } catch (e) { /* Adresse bleibt stehen */ }
  return true;
}

function auswerten() {
  var rueckkehr = parameterWeg();
  var z = lesen();
  stand = z;
  // `grund` steht hier nur nach "Zurueck" aus dem Zwischenspeicher des Browsers.
  if (!z) {
    if (rueckkehr) zeigen('dank');
    else if (grund) schliessen('dank', true);
    return;
  }
  if (z.gemeldet) { if (rueckkehr || grund) zeigen('bezahlt'); return; }
  abfragen(rueckkehr ? RUECKKEHR_VERSUCHE : 1);
}

function einrichten(optionen) {
  var erstes = haken === null;
  haken = optionen || {};
  if (!erstes) return;
  // Zurueck-Taste: der Browser holt die Seite samt altem Dialog aus dem Zwischenspeicher.
  window.addEventListener('pageshow', function (e) { if (e && e.persisted) auswerten(); });
  auswerten();
}

window.amZahlung = {
  VERSION: '1', FRIST_MIN: FRIST_MIN, ZAHLBAR_MIN: ZAHLBAR_MIN, ABFRAGE_MS: ABFRAGE_MS,
  RUECKKEHR_VERSUCHE: RUECKKEHR_VERSUCHE, HALTBAR_H: HALTBAR_H, SCHLUESSEL: SCHLUESSEL, FELDER: FELDER,
  KONFIG: KONFIG, ziel: ziel, einrichten: einrichten, starten: starten, merken: merken
};
})();
