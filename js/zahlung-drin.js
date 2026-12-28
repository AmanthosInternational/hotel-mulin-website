/*
 * Zahlung in der eigenen Seite (window.amZahlungDrin, Kontrakt K7): Adyen Drop-in im Dialog. Den
 * Betrag rechnet der Server, gebucht wird erst nach der Zahlung.
 *
 *   moeglich(antwortAngebote)      true, wenn die Angebotsantwort zuoberst zahlung: 'drin' traegt
 *   einrichten({ api, ereignis, kontakt, haeuser, verweise, texte })  einmal je Seite; nimmt ?zahlung=<vorgang> und einen offenen
 *     Vorgang auf. kontakt { postfach, telefon }, sonst das Impressum; der Rest nur, wo er von HAEUSER, VERWEISE, TEXTE abweicht
 *   starten({ behaelter, body, anzeige, sprache, seite, rueckfall, ereignis })
 *     body wie fuer /api/bookings, anzeige der gezeigte Endbetrag in Rappen (ganze Zahl),
 *     seite 'start' oder 'sofort', behaelter ohne transform (Vorgabe body des Dokuments).
 *
 * rueckfall(grund) kommt hoechstens einmal und nur, solange kein Zahlversuch gesendet ist; danach
 * nie, auch nicht nach Netzfehler oder Neuladen, sonst droht eine doppelte Zahlung. Darum traegt
 * der Speicher den Vorgang, sobald ein Versuch hinausgeht (vorher leer), und nie eine Angabe zur
 * Person; die haelt js/zahlung-angaben.js. Ungewiss heisst Pruefung, nie abgelehnt. Liegt der Vorgang
 * bei der Bank, darf der Gast ihn aufgeben; der Rueckfall bleibt gesperrt. Stil: ES5, wie booking.js.
 */
(function () {
'use strict';

var SCHLUESSEL = 'amZahlungDrin.v1';
var FELDER = ['v', 'vorgang', 'sitzung', 'haus', 'betrag', 'waehrung', 'zeit', 'gemeldet'];
var HAEUSER = ['MUBRIG'], VERWEISE = { en: { agb: './agb.html', impressum: './impressum.html' } };  // en gilt, wo eine Sprache fehlt
var DROPIN_VERSION = '6.51.0';
var SDK = 'https://checkoutshopper-{umgebung}.cdn.adyen.com/checkoutshopper/sdk/' + DROPIN_VERSION + '/adyen.';
var SRI_JS = 'sha384-EFT0bF9tyBZv3DKWj/UtxTZxwtbVjcE2dd8DvLYf6Tl2nLKr0nvDClmTtE6YRlYh';
var SRI_CSS = 'sha384-bsZ6v+NHQAtbhmqDutuebMCLR9M0YOEcokgpr1aI2OSvX6guNuBSrqOhdDgesFXX';
var START_MS = 8000;           // so lange warten wir auf start, danach auf das Drop-in
var ANTWORT_MS = 60000;        // der Server antwortet nach hoechstens 10 Sekunden und bucht im Hintergrund weiter (bis 75)
var ZUR_BANK_MS = 20000;       // steht die Seite nach der Weiterleitung noch, fragen wir nach
var ABSTAENDE_S = [2, 3, 5, 8, 13, 20, 30, 40, 50, 60, 60, 60];  // zusammen knapp sechs Minuten
var BANK_S = [2, 5, 10];        // so oft und so spaet nochmals, wenn das Ergebnis der Bank verloren ging
var ZWEIFEL_MS = 10000;        // abgelehnt aus stand gilt erst beim zweiten Mal, so weit auseinander
var VERSUCHE_MAX = 3;
var HALTBAR_MS = 24 * 3600000;
var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
var DATEN = ['paymentMethod', 'browserInfo', 'riskData', 'origin'];

// Je Ansicht Titel, Text und der zweite Text (Laden, lange Pruefung, kein Versuch mehr).
var TEXTE = {
  de: {
    zahlen: ['Sicher bezahlen', 'Gesamtbetrag {betrag}. Ihre Buchung entsteht erst mit der erfolgreichen Zahlung.', 'Die Zahlung wird vorbereitet.'],
    pruefung: ['Wir prüfen Ihre Zahlung', 'Das dauert bis zu einer Minute. Bitte lassen Sie die Seite offen und buchen Sie nicht erneut.', 'Die Prüfung dauert länger als üblich. Sobald die Zahlung bestätigt ist, erhalten Sie die Bestätigung per E-Mail. Bitte buchen Sie nicht erneut.'],
    bank: ['Ihre Zahlung ist noch nicht bestätigt', 'Haben Sie die Zahlung bei Ihrer Bank abgebrochen, können Sie neu beginnen. Ist die Zahlung doch schon freigegeben, erkennen wir das und schliessen Ihre Buchung ab.'],
    abgebrochen: ['Die Zahlung ist abgebrochen', 'Sie wurden nicht belastet. Falls Ihre Bank den Betrag reserviert hat, wird er wieder freigegeben. Sie können jetzt neu buchen.'],
    gebucht: ['Zahlung erfolgreich, Ihr Zimmer ist gebucht', 'Vielen Dank. Die Bestätigung erhalten Sie per E-Mail.'],
    abgelehnt: ['Die Zahlung wurde abgelehnt', 'Sie wurden nicht belastet. Bitte versuchen Sie es mit einer anderen Karte, oder schreiben Sie uns für eine andere Zahlart.', 'Sie wurden nicht belastet, und es ist keine Buchung entstanden. Bitte suchen Sie neu, oder schreiben Sie uns für eine andere Zahlart.', 'Sie wurden nicht belastet, und es ist keine Buchung entstanden. Ihre Angaben sind noch da: Bitte versuchen Sie es mit einer anderen Karte, oder schreiben Sie uns für eine andere Zahlart.'],
    nicht_verfuegbar: ['Das Zimmer ist nicht mehr verfügbar', 'Sie wurden nicht belastet, der reservierte Betrag wird freigegeben.'],
    klaerung: ['Wir schliessen Ihre Buchung ab', 'Zahlung eingegangen, die Bestätigung folgt per E-Mail, bitte nicht erneut buchen.'],
    geaendert: ['Das Angebot ist nicht mehr aktuell', 'Preis oder Verfügbarkeit hat sich geändert, bitte neu suchen. Sie wurden nicht belastet.'],
    fehler: ['Die Zahlung konnte nicht starten', 'Sie wurden nicht belastet, bitte neu suchen.'],
    knopf: { andere: 'Andere Zahlart, zum Beispiel Twint', nochmals: 'Andere Karte verwenden', pruefen: 'Status prüfen', abbrechen: 'Abbrechen und neu beginnen', neu: 'Neu suchen', wieder: 'Zurück zu Ihren Angaben', zu: 'Schliessen' },
    karte: 'Karte', nummer: 'Buchungsnummer', agb: 'Es gelten unsere Allgemeinen Geschäftsbedingungen (AGB).', datenschutz: 'Datenschutzerklärung', fragen: 'Fragen? Wir helfen gerne:', impressum: 'Kontakt', locale: 'de-DE',
    app: { bank: { 1: 'Haben Sie die Zahlung in der App abgebrochen, können Sie neu beginnen. Ist die Zahlung doch schon freigegeben, erkennen wir das und schliessen Ihre Buchung ab.' }, abgebrochen: { 1: 'Haben Sie die Zahlung in der App doch noch freigegeben, geht der Betrag an Sie zurück. Sie können jetzt neu buchen.' }, abgelehnt: { 1: 'Sie wurden nicht belastet. Bitte versuchen Sie es nochmals oder wählen Sie eine andere Zahlart.', 3: 'Sie wurden nicht belastet, und es ist keine Buchung entstanden. Ihre Angaben sind noch da: Bitte versuchen Sie es nochmals, oder schreiben Sie uns für eine andere Zahlart.' }, nicht_verfuegbar: { 1: 'Es ist keine Buchung entstanden, der freigegebene Betrag geht an Sie zurück.' }, knopf: { nochmals: 'Andere Zahlart wählen' } }
  },
  en: {
    zahlen: ['Secure payment', 'Total {betrag}. Your booking is only made once the payment has gone through.', 'We are preparing the payment.'],
    pruefung: ['Checking your payment', 'This can take up to a minute. Please keep this page open and do not book again.', 'The check is taking longer than usual. As soon as the payment is confirmed, you will receive the confirmation by email. Please do not book again.'],
    bank: ['Your payment is not confirmed yet', 'If you cancelled the payment at your bank, you can start again. If the payment has been approved after all, we will notice and complete your booking.'],
    abgebrochen: ['The payment has been cancelled', 'You have not been charged. If your bank has reserved the amount, it will be released. You can book again now.'],
    gebucht: ['Payment successful, your room is booked', 'Thank you. You will receive the confirmation by email.'],
    abgelehnt: ['The payment was declined', 'You have not been charged. Please try another card, or write to us for another way to pay.', 'You have not been charged and no booking was made. Please search again, or write to us for another way to pay.', 'You have not been charged and no booking was made. Your details are still here: please try another card, or write to us for another way to pay.'],
    nicht_verfuegbar: ['The room is no longer available', 'You have not been charged, the reserved amount will be released.'],
    klaerung: ['We are completing your booking', 'Payment received, the confirmation will follow by email, please do not book again.'],
    geaendert: ['This offer is no longer up to date', 'The price or availability has changed, please search again. You have not been charged.'],
    fehler: ['The payment could not start', 'You have not been charged, please search again.'],
    knopf: { andere: 'Another way to pay, for example Twint', nochmals: 'Use another card', pruefen: 'Check status', abbrechen: 'Cancel and start again', neu: 'Search again', wieder: 'Back to your details', zu: 'Close' },
    karte: 'Card', nummer: 'Booking number', agb: 'Our terms and conditions apply.', datenschutz: 'Privacy policy', fragen: 'Questions? We are happy to help:', impressum: 'Contact', locale: 'en-US',
    app: { bank: { 1: 'If you cancelled the payment in the app, you can start again. If the payment has been approved after all, we will notice and complete your booking.' }, abgebrochen: { 1: 'If you approved the payment in the app after all, the amount will be returned to you. You can book again now.' }, abgelehnt: { 1: 'You have not been charged. Please try again or choose another way to pay.', 3: 'You have not been charged and no booking was made. Your details are still here: please try again, or write to us for another way to pay.' }, nicht_verfuegbar: { 1: 'No booking was made, the approved amount will be returned to you.' }, knopf: { nochmals: 'Choose another way to pay' } }
  }
};
// Je Ansicht Knoepfe, Kontakt, Farbe, und ob das Schliessen den Vorgang vergisst: nur, wenn er
// sicher nicht belastet ist. Waehrend ein Versuch laeuft, laesst sich nichts schliessen.
var ANSICHTEN = {
  zahlen: { knoepfe: ['andere'], vergessen: true, farbe: '#2C2C2C' },
  pruefung: { knoepfe: [], farbe: '#B45309' },
  bank: { knoepfe: ['abbrechen', 'pruefen'], farbe: '#B45309' },
  abgebrochen: { knoepfe: ['zu'], farbe: '#2C2C2C' },
  gebucht: { knoepfe: ['zu'], farbe: '#047857' },
  abgelehnt: { knoepfe: ['nochmals'], kontakt: true, vergessen: true, farbe: '#B91C1C' },
  nicht_verfuegbar: { knoepfe: ['neu'], kontakt: true, vergessen: true, farbe: '#B91C1C' },
  klaerung: { knoepfe: ['zu'], kontakt: true, farbe: '#B45309' },
  geaendert: { knoepfe: ['neu'], farbe: '#B45309' },
  fehler: { knoepfe: ['neu'], kontakt: true, vergessen: true, farbe: '#B91C1C' }
};

var STIL = '.amzd-grund{position:fixed;top:0;right:0;bottom:0;left:0;z-index:100000;display:flex;padding:12px;overflow:auto;background:rgba(0,0,0,.55)}' +
  '.amzd{position:relative;box-sizing:border-box;width:100%;max-width:480px;margin:auto;padding:28px 16px 20px;background:#fff;color:#2C2C2C;border-top:6px solid;border-radius:12px;font-family:var(--font-body,sans-serif);text-align:center;outline:none}' +
  '.amzd>h2{margin:0 36px 12px;font-size:1.35rem;line-height:1.3;color:#2C2C2C;font-family:var(--font-heading,inherit)}' +
  '.amzd>p{margin:0 0 12px;font-size:1rem;line-height:1.5;color:#2C2C2C}.amzd>.amzd-klein{font-size:.875rem;color:#595959}.amzd-klein a{color:inherit;text-decoration:underline}.amzd-klein a+a{display:block}' +
  '.amzd-knopf{display:block;box-sizing:border-box;width:100%;min-height:48px;margin:0 0 10px;padding:10px 16px;border:1px solid #767676;border-radius:8px;background:#fff;color:#2C2C2C;font:inherit;font-weight:600;cursor:pointer}' +
  '.amzd-knopf[disabled]{opacity:.5;cursor:default}.amzd-feld{margin:0 0 16px;text-align:left}' +
  '.amzd-x{position:absolute;top:6px;right:6px;width:44px;min-height:44px;margin:0;padding:0;border:0;font-size:1.6rem;font-weight:400;line-height:1}' +
  '.amzd-knopf:focus-visible,.amzd-klein a:focus-visible{outline:3px solid #1D4ED8;outline-offset:2px}';

var haken = null;        // Werte aus einrichten(), ergaenzt um die Vorgabe
var auftrag = null;      // laufendes starten(): Optionen, Sitzung, Antwort von start, Zahl der Versuche
var frage = null;        // Vorgang, dessen Ausgang wir erfragen
var ausBank = null;      // Ergebnis der Bank, bis der Server es hat: { vorgang, details, nr }; nie im Speicher
var sdk = null;          // Versprechen: Skript und Stil sind da
var grund = null, dropin = null, vorherFokus = null, uhr = null;  // Dialog im Dokument und was daran haengt
var app = false;         // zuletzt wurde in einer App bezahlt (Twint), nicht mit Karte
var lauf = 0;            // macht Antworten auf ueberholte Schritte wirkungslos

function jetzt() { return new Date().getTime(); }
function ganz(n) { return typeof n === 'number' && isFinite(n) && Math.floor(n) === n && n >= 0; }
// Nur Zeichenketten: test(undefined) prueft sonst das Wort undefined.
function passt(wert, form) { return typeof wert === 'string' && form.test(wert); }
function gueltig(z) {
  return !!z && typeof z === 'object' && Object.keys(z).sort().join() === FELDER.slice().sort().join() && z.v === 1 &&
    (z.vorgang === '' || passt(z.vorgang, UUID)) && passt(z.sitzung, UUID) && haken.haeuser.indexOf(z.haus) >= 0 && ganz(z.betrag) &&
    passt(z.waehrung, /^[A-Z]{3}$/) && ganz(z.zeit) && z.zeit <= jetzt() + 60000 && typeof z.gemeldet === 'boolean';
}

// Schreibt den Zustand; vorgang bleibt leer, bis ein Zahlversuch hinausgeht, haus ist immer ein eigenes.
function merken(vorgang, betrag, waehrung) {
  return schreiben({ v: 1, vorgang: vorgang, sitzung: auftrag.sitzung, haus: haken.haeuser[Math.max(0, haken.haeuser.indexOf(auftrag.haus))], betrag: betrag, waehrung: waehrung, zeit: jetzt(), gemeldet: false });
}
function schreiben(z) { try { window.localStorage.setItem(SCHLUESSEL, JSON.stringify(z)); return true; } catch (e) { return false; } }
// Nur was wirklich im Speicher steht: zwei Tabs sehen so denselben Vorgang.
function lesen() {
  var z = null;
  try { z = JSON.parse(window.localStorage.getItem(SCHLUESSEL)); } catch (e) { /* fremder Inhalt oder gesperrt */ }
  if (gueltig(z) && jetzt() - z.zeit < HALTBAR_MS) return z;
  try { window.localStorage.removeItem(SCHLUESSEL); } catch (e2) { /* gesperrt */ }
  return null;
}

function uuid() {
  return '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, function (c) {
    return (c ^ (window.crypto.getRandomValues(new Uint8Array(1))[0] & (15 >> (c / 4)))).toString(16);
  });
}

function melden(name, daten) {
  var f = (auftrag && auftrag.ereignis) || (haken && haken.ereignis);
  try { if (f) f(name, daten || {}); } catch (e) { /* Messung bricht nie den Ablauf */ }
}

// Antwort { status, daten }; Netzfehler und Zeitueberschreitung lehnen ab.
function senden(weg, body, ms) {
  return new Promise(function (gut, schlecht) {
    setTimeout(schlecht, ms);
    window.fetch(haken.api + '/api/zahlung/' + weg, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), mode: 'cors'
    }).then(function (res) {
      function fertig(d) { gut({ status: res.status, daten: d && typeof d === 'object' ? d : {} }); }
      return res.json().then(fertig, function () { fertig(null); });
    }).then(null, schlecht);
  });
}

// ---- Dialog ----
function mischen(vorgabe, neu) {  // eine Kopie; eine neue Sprache beginnt mit Englisch
  var w = JSON.parse(JSON.stringify(vorgabe));
  Object.keys(neu || {}).forEach(function (k) { if (neu[k] != null) w[k] = typeof neu[k] === 'object' ? mischen(w[k] || w.en || {}, neu[k]) : neu[k]; });
  return w;
}
function texte() {
  var s = auftrag && auftrag.sprache;
  try { s = s || (typeof window.getLang === 'function' && window.getLang()) || document.documentElement.lang; } catch (e) { /* egal */ }
  s = haken.texte[String(s || '').slice(0, 2).toLowerCase()] || haken.texte.en;
  return app ? mischen(s, s.app) : s;
}
function angaben(was) { try { return !!window.amZahlungAngaben[was](); } catch (e) { return false; } }
function bauen(art, klasse, inhalt) {
  var el = document.createElement(art);
  if (klasse) el.className = klasse;
  if (inhalt) el.textContent = inhalt;
  return el;
}

function wecker(f, ms) {
  if (uhr !== null) clearTimeout(uhr);
  uhr = f ? setTimeout(function () { uhr = null; f(); }, ms) : null;
}
function abraeumen() {
  lauf += 1;
  wecker(null);
  try { if (dropin) dropin.unmount(); } catch (e) { /* schon weg */ }
  dropin = null;
  if (grund && grund.parentNode) grund.parentNode.removeChild(grund);
}

function sicht() { return grund && grund.getAttribute('data-ansicht'); }
function schliessen() {
  var ansicht = sicht();
  abraeumen();
  if (ansicht && ANSICHTEN[ansicht].vergessen) vergessen();
  grund = auftrag = frage = null;
  try { if (vorherFokus && vorherFokus.focus) vorherFokus.focus(); } catch (e) { /* Element weg */ }
}
// Nach der Rueckkehr von der Bank steht hinter dem Dialog kein Formular: neu geladen kommt es wieder.
function beenden(neu) {
  var fehlt = !auftrag && /^abge/.test(sicht()) && angaben('da');
  schliessen();
  if (neu || fehlt) window.location.reload();
}
// Der Vorgang ist sicher nicht belastet und der Gast ist fertig damit; die Sitzung bleibt. Nach einem
// Abbruch bleibt auch der Betrag: daran erkennt beginnen(), dass der Rueckfall gesperrt ist.
function vergessen() {
  var z = lesen();
  if (!z || !frage || z.vorgang !== frage.vorgang) return;
  z.vorgang = '';
  if (!frage.aufgegeben && !(auftrag && auftrag.gesperrt)) z.betrag = 0;
  schreiben(z);
}

function knopf(name) {
  var k = bauen('button', 'amzd-knopf', texte().knopf[name]);
  k.type = 'button'; k.setAttribute('data-knopf', name);
  k.addEventListener('click', function () {
    if (name === 'andere') rueckfallen('wahl');
    else if (name === 'nochmals') formular();
    else if (name === 'pruefen') pruefen(frage.vorgang);
    else if (name === 'abbrechen') aufgeben();
    else beenden(name !== 'zu');
  });
  return k;
}

function sperren(welche, zu) {
  Array.prototype.forEach.call(grund.querySelectorAll('button'), function (k) { if (welche.test(k.getAttribute('data-knopf'))) k.disabled = zu; });
}

// Titel und Text im stehenden Dialog wechseln, waehrend eine Antwort aussteht.
function sagen(name) {
  var teile = grund.children[1].children;
  teile[0].textContent = texte()[name][0]; teile[1].textContent = texte()[name][1];
  grund.scrollTop = 0;
}

// `mehr`: text (2 oder 3 statt 1), knoepfe, nummer der Buchung, kontakt.
function zeigen(ansicht, mehr) {
  var a = ANSICHTEN[ansicht], m = mehr || {}, w = texte(), v = haken.verweise[w.locale.slice(0, 2)] || haken.verweise.en, dialog = bauen('div', 'amzd'), zu = knopf('zu'), p;
  function dazu(art, klasse, inhalt) { return dialog.appendChild(bauen(art, klasse, inhalt)); }
  function verweis(ziel, inhalt) { var l = p.appendChild(bauen('a', '', inhalt)); l.href = ziel; l.rel = 'noopener'; return l; }
  if (!grund) vorherFokus = document.activeElement;
  if (auftrag) auftrag.laeuft = false;
  if (ansicht === 'gebucht' || ansicht === 'klaerung') angaben('vergessen');
  abraeumen();
  grund = bauen('div', 'amzd-grund'); grund.setAttribute('data-ansicht', ansicht);
  [['role', 'dialog'], ['aria-modal', 'true'], ['aria-labelledby', 'amzdTitel'], ['aria-describedby', 'amzdText']]
    .forEach(function (x) { dialog.setAttribute(x[0], x[1]); });
  dialog.tabIndex = -1; dialog.style.borderTopColor = a.farbe;
  dazu('h2', '', w[ansicht][0]).id = 'amzdTitel';
  p = dazu('p', '', w[ansicht][m.text || 1]);
  p.id = 'amzdText'; p.setAttribute('aria-live', 'polite');
  if (m.nummer) dazu('p', 'amzd-klein', w.nummer + ' ' + m.nummer);
  if (ansicht === 'zahlen') dazu('div', 'amzd-feld');  // hier sitzt das Drop-in
  (m.knoepfe || a.knoepfe).forEach(function (name) { dialog.appendChild(knopf(name)); });
  if (ansicht === 'zahlen') { p = dazu('p', 'amzd-klein'); ['agb', 'datenschutz'].forEach(function (n) { if (v[n]) verweis(v[n], w[n]).target = '_blank'; }); }
  if (a.kontakt || m.kontakt) {
    p = dazu('p', 'amzd-klein', w.fragen + ' ');
    if (haken.kontakt) {
      verweis('mailto:' + haken.kontakt.postfach, haken.kontakt.postfach);
      p.appendChild(bauen('span', '', ', '));
      verweis('tel:' + haken.kontakt.telefon.replace(/ /g, ''), haken.kontakt.telefon).style.whiteSpace = 'nowrap';
    } else verweis(v.impressum, w.impressum).target = '_blank';
  }
  zu.className += ' amzd-x'; zu.textContent = '×'; zu.setAttribute('aria-label', w.knopf.zu);
  dialog.appendChild(zu);
  [bauen('style', '', STIL), dialog].forEach(function (el) { grund.appendChild(el); });
  grund.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !(auftrag && auftrag.laeuft)) beenden(); });
  ((auftrag && auftrag.behaelter) || document.body).appendChild(grund);
  dialog.focus();
}

// ---- Vor dem ersten Zahlversuch ----
function rueckfallen(warum) {
  var a = auftrag;
  if (a.gesendet || a.gesperrt) { zeigen('fehler'); return; }
  melden('zahlung_drin_rueckfall', { step: warum });
  angaben('vergessen');
  schliessen();
  if (a.rueckfall) a.rueckfall(warum);
}

function starten(o) {
  if (grund) return;
  auftrag = { behaelter: o.behaelter, body: o.body, haus: (o.body || {}).propertyId, anzeige: o.anzeige, sprache: o.sprache, seite: o.seite,
    rueckfall: o.rueckfall, ereignis: o.ereignis, gesendet: false, gesperrt: false, laeuft: false, versuche: 0 };
  if (!haken) { rueckfallen('aufruf'); return; }
  naechster();
}
// Ein anderer Zahlversuch ist noch offen, auch aus einem zweiten Tab: erst sein Ausgang, dann ein neuer Vorgang.
function naechster() {
  var alt = lesen();
  if (alt && alt.vorgang && !alt.gemeldet && !(frage && frage.vorgang === alt.vorgang)) pruefen(alt.vorgang);
  else beginnen();
}

function beginnen() {
  var a = auftrag, alt = lesen(), body = {}, meiner;
  zeigen('zahlen', { text: 2, knoepfe: [] });  // welche Zahlarten es gibt, sagt erst start
  meiner = lauf;
  a.gesperrt = !!alt && !alt.gemeldet && alt.betrag > 0;
  try { a.sitzung = alt && !alt.gemeldet ? alt.sitzung : uuid(); } catch (e) { rueckfallen('browser'); return; }
  if (!merken('', a.gesperrt ? alt.betrag : 0, 'CHF')) { rueckfallen('speicher'); return; }
  Object.keys(a.body).forEach(function (k) { body[k] = a.body[k]; });
  body.upsells = (body.upsells || []).map(function (u) { return u && u.id ? u.id : u; });
  body.sitzung = a.sitzung; body.seite = a.seite; body.anzeige = a.anzeige;
  a.body = null;  // ab hier haelt die Seite keine Gastdaten mehr
  senden('start', body, START_MS).then(function (x) {
    var d = x.daten;
    if (meiner !== lauf) return;
    // Neuer Preis, oder ein Betrag, den der Gast nicht gesehen hat: neu suchen, kein Rueckfall.
    if (x.status === 409 && (d.grund === 'betrag' || d.grund === 'angebot')) { zeigen('geaendert'); return; }
    if (x.status !== 200 || !passt(d.vorgang, UUID) || !ganz(d.betrag) || !passt(d.waehrung, /^[A-Z]{3}$/) || !d.methoden ||
      !passt(d.clientKey, /^\S+$/) || !passt(d.umgebung, /^(test|live)$/)) {
      rueckfallen(x.status === 409 && passt(d.grund, /^[a-z]{1,20}$/) ? d.grund : 'antwort');
      return;
    }
    if (d.betrag !== a.anzeige) { zeigen('geaendert'); return; }
    a.start = d;
    formular();
  }, function () { if (meiner === lauf) rueckfallen('stumm'); });
}

function holen(art, attribute) {
  return new Promise(function (gut, schlecht) {
    var el = document.createElement(art);
    Object.keys(attribute).forEach(function (k) { el[k] = attribute[k]; });
    el.crossOrigin = 'anonymous';
    el.onload = gut;
    el.onerror = function () { document.head.removeChild(el); schlecht(new Error('nicht geladen')); };
    document.head.appendChild(el);
  });
}
function sdkLaden(umgebung) {
  var ort = SDK.replace('{umgebung}', umgebung);
  sdk = sdk || Promise.all([holen('link', { rel: 'stylesheet', integrity: SRI_CSS, href: ort + 'css' }),
    holen('script', { async: true, integrity: SRI_JS, src: ort + 'js' })]).then(null, function (e) { sdk = null; throw e; });
  return sdk;
}

// Drop-in einsetzen, beim ersten Mal und nach einer Ablehnung im selben Vorgang.
function formular() {
  var a = auftrag, d = a.start, arten = d.methoden.paymentMethods || [], art = arten[0], meiner, dialog;
  var twint = arten.some(function (m) { return m.type === 'twint'; });
  arten.forEach(function (m) { if (m.type === 'scheme') m.name = texte().karte; });  // das Konto nennt sie immer "Cards"
  zeigen('zahlen', { text: 2, knoepfe: a.gesendet || a.gesperrt || twint ? [] : null });
  meiner = lauf;
  dialog = grund.children[1];
  function bereit() {
    if (meiner !== lauf || a.laeuft) return;
    wecker(null);
    dialog.children[1].textContent = texte().zahlen[1].replace('{betrag}', d.waehrung + ' ' + (d.betrag / 100).toFixed(2));
    if (!a.gezeigt) { a.gezeigt = true; melden('zahlung_drin_gezeigt'); }
  }
  wecker(function () { rueckfallen('skript'); }, START_MS);
  sdkLaden(d.umgebung).then(function () {
    return meiner !== lauf ? null : window.AdyenWeb.AdyenCheckout({
      clientKey: d.clientKey, environment: d.umgebung, locale: texte().locale, countryCode: 'CH',
      amount: { value: d.betrag, currency: d.waehrung }, paymentMethodsResponse: d.methoden, analytics: { enabled: false },
      onSubmit: function (zustand, teil, actions) { if (meiner === lauf) bezahlen(zustand, actions); }
    });
  }).then(function (checkout) {
    if (meiner !== lauf) return;
    // Bereit ist eine Karte erst mit ihren Feldern; andere Zahlarten haben keine.
    dropin = new window.AdyenWeb.Dropin(checkout, art && art.type === 'scheme' ?
      { paymentMethodsConfiguration: { card: { onConfigSuccess: bereit } } } : { onReady: bereit });
    dropin.mount(dialog.children[2]);
  }).then(null, function () { if (meiner === lauf) rueckfallen('skript'); });
}

// ---- Ab dem ersten Zahlversuch ----
function bezahlen(zustand, actions) {
  var a = auftrag, d = a.start, meiner = lauf, daten = {}, da = lesen();
  if (a.laeuft) return;
  // Ein anderer Tab hat inzwischen gezahlt: seinen Ausgang zeigen statt nochmals zahlen.
  if (da && da.vorgang && da.vorgang !== d.vorgang) { pruefen(da.vorgang); return; }
  if (!merken(d.vorgang, d.betrag, d.waehrung)) { rueckfallen('speicher'); return; }
  wecker(null);
  a.laeuft = a.gesendet = true;
  a.versuche += 1;
  frage = { vorgang: d.vorgang, nr: 0, zweifel: 0 };
  sperren(/^(andere|zu)$/, true);
  sagen('pruefung');  // die Antwort dauert Sekunden, der Gast soll sofort etwas lesen
  DATEN.forEach(function (k) { if (zustand.data[k] !== undefined) daten[k] = zustand.data[k]; });
  melden('zahlung_drin_gesendet');
  senden('zahlen', { vorgang: d.vorgang, sitzung: a.sitzung, daten: daten }, ANTWORT_MS).then(function (x) {
    var action = x.daten.action;
    if (meiner !== lauf) return;
    // 400 und 403 (Form, fremde Sitzung): hier ging sicher nichts hinaus.
    if (x.status === 400 || x.status === 403) zeigen('fehler');
    else if (x.status === 200 && x.daten.ergebnis === 'aktion' && action && action.type === 'redirect' && passt(action.url, /^https?:/)) {
      wecker(function () { pruefen(d.vorgang); }, ZUR_BANK_MS);
      actions.resolve({ resultCode: 'RedirectShopper', action: action });
    } else if (x.status !== 200 || !ausgang(x.daten)) pruefen(d.vorgang, true);
  }, function () { if (meiner === lauf) pruefen(d.vorgang, true); });
}

// Zeigt einen endgueltigen Ausgang; false heisst: noch keiner, weiter fragen. zahlart steht nur da, wo es keine Karte ist.
function ausgang(d) {
  var e = d.ergebnis, a = auftrag, zuEnde = !a || a.versuche >= VERSUCHE_MAX;
  app = !!d.zahlart;
  if (e === 'gebucht' && passt(d.buchung, /^[A-Za-z0-9-]{1,40}$/)) gebucht(d.buchung);
  else if (e === 'klaerung') zeigen('klaerung');
  else if (e !== 'abgelehnt' && e !== 'nicht_verfuegbar') return false;
  else if (a && !a.gesendet) {
    vergessen();  // geklaert ist ein frueherer Versuch oder der eines anderen Tabs, jetzt kommt der eigene
    if (a.start) formular(); else naechster();
  } else if (e === 'nicht_verfuegbar') zeigen(e);
  else if (frage.aufgegeben) { vergessen(); frage = null; zeigen('abgebrochen', !a && angaben('da') ? { knoepfe: ['wieder'] } : null); }
  else { melden('zahlung_drin_abgelehnt'); zeigen(e, !zuEnde ? null : angaben('da') ? { text: 3, knoepfe: ['wieder'] } : { text: 2, knoepfe: ['neu'] }); }
  return true;
}

function gebucht(nummer) {
  var z = lesen();
  function daten() { return { booking_id: nummer, total_price: z.betrag / 100, currency: z.waehrung }; }
  if (z && z.vorgang === frage.vorgang && !z.gemeldet) {
    z.gemeldet = true;
    if (schreiben(z)) {
      melden('zahlung_drin_ok');
      melden('booking_confirmed', daten());
      melden('payment_completed', daten());
    }
  }
  zeigen('gebucht', { nummer: nummer });
}

// Fragt den Ausgang mit wachsendem Abstand, zuerst sofort oder nach dem ersten Abstand.
function pruefen(vorgang, spaet) {
  frage = { vorgang: vorgang, nr: 0, zweifel: 0, aufgegeben: !!frage && frage.vorgang === vorgang && frage.aufgegeben };
  zeigen('pruefung');
  if (spaet) spaeter(0); else fragen();
}
function spaeter(mindestens) {
  if (frage.nr >= ABSTAENDE_S.length && !mindestens) { if (sicht() !== 'bank') zeigen('pruefung', { text: 2, knoepfe: ['pruefen'], kontakt: true }); return; }
  wecker(fragen, Math.max(mindestens, (ABSTAENDE_S[frage.nr] || 0) * 1000));
  frage.nr += 1;
}
function fragen() {
  var f = frage, meiner = lauf, bank = ausBank && ausBank.vorgang === f.vorgang ? ausBank : null;
  // Ging das Ergebnis der Bank verloren, geht dasselbe nochmals hinaus: der Server erkennt es wieder.
  function ungewiss(verloren) {
    f.zweifel = 0;
    if (bank && verloren && bank.nr < BANK_S.length) { wecker(fragen, BANK_S[bank.nr] * 1000); bank.nr += 1; return; }
    if (bank) ausBank = null;
    spaeter(0);
  }
  senden(bank ? 'details' : 'stand', bank ? { vorgang: f.vorgang, details: bank.details } : { vorgang: f.vorgang }, ANTWORT_MS).then(function (x) {
    if (meiner !== lauf) return;
    if (x.status !== 200) { ungewiss(x.status >= 500 || x.status === 429); return; }
    if (bank) ausBank = null;
    if (x.daten.ergebnis === 'abgelehnt' && !bank) {
      // Ein verspaeteter Zahlversuch kann noch ankommen: eine Antwort allein gibt nichts frei.
      if (!f.zweifel) f.zweifel = jetzt();
      if (jetzt() - f.zweifel < ZWEIFEL_MS) { spaeter(ZWEIFEL_MS); return; }
    } else f.zweifel = 0;
    if (ausgang(x.daten)) return;
    if (!bank) beiDerBank(x.daten);
    spaeter(0);
  }, function () { if (meiner === lauf) ungewiss(true); });
}

// Der Vorgang liegt bei der Bank und beim Server laeuft nichts: der Gast darf ihn aufgeben, sofern
// dieser Browser seine Sitzung hat. Steht die Ansicht schon, bleibt sie samt Fokus stehen.
function beiDerBank(d) {
  var z = lesen(), soll = d.ergebnis === 'pruefung' && d.bank === true && z && z.vorgang === frage.vorgang ? 'bank' : 'pruefung';
  if (sicht() !== soll) zeigen(soll);
}
// Nur abgelehnt auf den Abbruch selbst gibt den Weg frei, ohne Zweifelsfrist: der Server hat die
// Zahlungen gelesen. Alles andere ist ungewiss, dann laufen die Abfragen von vorn.
function aufgeben() {
  var f = frage, z = lesen(), dialog = grund.children[1], meiner;
  function weiter() {
    f.nr = f.zweifel = 0;
    sperren(/^(abbrechen|pruefen)$/, false);
    sagen(sicht());
    if (document.activeElement === dialog) dialog.children[2].focus();
    spaeter(0);
  }
  if (!z) { pruefen(f.vorgang); return; }
  wecker(null); meiner = lauf += 1;  // eine Abfrage, die noch unterwegs ist, zaehlt nicht mehr
  f.aufgegeben = true;
  sperren(/^(abbrechen|pruefen)$/, true); sagen('pruefung'); dialog.focus();
  senden('stand', { vorgang: f.vorgang, sitzung: z.sitzung, abbrechen: true }, ANTWORT_MS).then(function (x) {
    if (meiner !== lauf) return;
    if (x.status === 200) { if (ausgang(x.daten)) return; beiDerBank(x.daten); }
    weiter();
  }, function () { if (meiner === lauf) weiter(); });
}

// ---- Rueckkehr und naechster Besuch ----
function parameter(name) {
  var m = new RegExp('[?&]' + name + '=([^&]*)').exec(window.location.search);
  try { return m ? decodeURIComponent(m[1]) : ''; } catch (e) { return m[1]; }
}
function aufnehmen() {
  var vorgang = parameter('zahlung'), bank = parameter('redirectResult'), z = lesen(), rest;
  if (UUID.test(vorgang)) {
    rest = window.location.search.slice(1).split('&').filter(function (p) { return !/^(zahlung|redirectResult)=/.test(p); }).join('&');
    try { window.history.replaceState(null, '', window.location.pathname + (rest ? '?' + rest : '') + window.location.hash); } catch (e) { /* bleibt stehen */ }
    if (bank) ausBank = { vorgang: vorgang, details: { redirectResult: bank }, nr: 0 };
    pruefen(vorgang);
  } else if (z && z.vorgang && !z.gemeldet) pruefen(z.vorgang);
  else if (grund && frage) pruefen(frage.vorgang);
}

function einrichten(o) {
  var erstes = haken === null;
  haken = mischen({ verweise: VERWEISE, texte: TEXTE }, o); haken.haeuser = [].concat((o || {}).haeuser || HAEUSER);
  if (!erstes) return;
  // Verlaesst der Fokus den Dialog, kommt er zurueck; die Kartenfelder sind Rahmen im Dialog.
  document.addEventListener('focusin', function (e) {
    if (grund && e.target && e.target !== document && !grund.contains(e.target)) grund.children[1].focus();
  });
  // Zurueck von der Bank: der Browser holt die Seite samt Dialog aus dem Zwischenspeicher.
  window.addEventListener('pageshow', function (e) { if (e && e.persisted && !(auftrag && !auftrag.gesendet)) aufnehmen(); });
  aufnehmen();
}

window.amZahlungDrin = {
  DROPIN_VERSION: DROPIN_VERSION, TEXTE: TEXTE, einrichten: einrichten, starten: starten,
  moeglich: function (antwortAngebote) { return !!antwortAngebote && antwortAngebote.zahlung === 'drin'; }
};
})();
