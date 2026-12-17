/*
 * Texte zum Gaestecode, de und en, Segment 3 des Bauplans mulin-gaestecode (K4,
 * tests/fixtures/gast-api.json). Gelesen von js/gast-seite.js (Seite /gast) und
 * js/gast-code.js (Bausteine der Buchungsstrecke). ES5, ohne DOM.
 *
 *   window.amGastTexte.text(schluessel, sprache, werte)  Text mit {platzhalter} aus werte
 *   window.amGastTexte.geltung(sprache, bis)             Saetze zur Geltung des Codes
 *   window.amGastTexte.rabattText(mit, ohne, sprache)    mit Zahl nur, wenn GELTUNG.rabatt steht
 *   window.amGastTexte.datum(iso, sprache)               JJJJ-MM-TT lesbar, sonst ''
 *   window.amGastTexte.sprache(wert)                     'de', 'en' oder null
 *
 * GELTUNG ist die einzige Stelle fuer Daten und Rabattzahl: jeder Text holt sie von hier.
 * Eine leere Rabattzahl heisst Text ohne Zahl. Die Zustaende tragen die Namen der Fixture.
 */
(function () {
'use strict';

var GELTUNG = {
  aufenthaltAb: '2027-01-28',
  sommerVon: '2027-07-18',
  sommerBis: '2027-08-15',
  rabatt: ''
};

var MONATE = {
  de: ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober',
    'November', 'Dezember'],
  en: ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October',
    'November', 'December']
};

var TEXTE = {
  de: {
    seitentitel: 'Neuigkeiten vom Hotel Mulin | Hotel Mulin Brigels',
    titel: 'Neuigkeiten vom Hotel Mulin',
    einleitung: 'Vier bis sechs Nachrichten im Jahr: Saisonstart, freie Wochen, Angebote für Stammgäste. ' +
      'Sie bestätigen die Anmeldung mit einem Klick und können sich jederzeit ebenso wieder abmelden.',
    dank: 'Als Dank erhalten Sie nach der Bestätigung einen persönlichen Gästecode.',
    tokenEinleitung: 'Bitte bestätigen Sie Ihre Anmeldung mit einem Klick.',
    knopfJa: 'Ja, ich möchte Neuigkeiten vom Mulin erhalten',
    knopfBestaetigen: 'Anmeldung bestätigen',
    email: 'E-Mail-Adresse',
    emailFehlt: 'Bitte geben Sie Ihre E-Mail-Adresse ein.',
    emailFalsch: 'Bitte prüfen Sie die E-Mail-Adresse.',
    laeuft: 'Einen Moment ...',
    sprache: 'Sprache',
    geltungTitel: 'So gilt der Gästecode',
    gEinmal: 'Er gilt einmal, für eine Buchung auf hotelmulin.ch und für Aufenthalte ab dem {ab}.',
    gPreisMit: 'Er gilt nur für den nicht erstattbaren Preis und senkt ihn um {rabatt} Prozent.',
    gPreisOhne: 'Er gilt nur für den nicht erstattbaren Preis und öffnet dort einen tieferen Gästepreis.',
    gAus: 'Ausgenommen sind Freitag und Samstag im Februar, die Zeit vom {sommer} und das kleine Einzelzimmer.',
    gFrist: 'Sie können ihn zwölf Monate lang einlösen.',
    gBis: 'Sie können ihn bis zum {bis} einlösen.',
    zeitraum: '{von} bis {bis}',
    angenommen: 'Danke. Wenn die Adresse stimmt, erhalten Sie in wenigen Minuten eine E-Mail von uns. ' +
      'Erst mit dem Klick auf den Link darin ist Ihre Anmeldung bestätigt.',
    code: 'Danke, Ihre Anmeldung ist bestätigt. Ihr persönlicher Gästecode:',
    schon: 'Sie sind bereits angemeldet, und Ihr Gästecode ist schon vergeben. Haben Sie damit eine Buchung ' +
      'begonnen und noch nicht bezahlt, bezahlen Sie diese über den Link in der Mail, oder versuchen Sie es ' +
      'neu, sobald die offene Buchung verfallen ist. Ihr Gästecode:',
    eingeloest: 'Ihr Gästecode wurde bereits für eine Buchung eingelöst. Er gilt nur einmal. ' +
      'Danke, dass Sie bei uns zu Gast sind.',
    unbekannt: 'Diesen Link kennen wir nicht, oder er gilt nicht mehr. Sie können sich hier neu anmelden.',
    abgelaufen: 'Dieser Link ist abgelaufen. Bitte melden Sie sich hier neu an, Sie erhalten dann einen neuen Link.',
    widerspruch: 'Erledigt. Sie erhalten vom Hotel Mulin keine Nachrichten mehr.',
    geloescht: 'Ihre Angaben löschen wir.',
    dienst_aus: 'Das ist im Moment online nicht möglich. Schreiben Sie uns bitte formlos an die Adresse in ' +
      'Ziffer 1 der Datenschutzerklärung, wir erledigen es von Hand.',
    netzfehler: 'Die Verbindung hat nicht geklappt. Bitte versuchen Sie es in einem Moment erneut ' +
      'oder schreiben Sie uns an die Adresse in Ziffer 1 der Datenschutzerklärung.',
    kontakt: 'Zur Datenschutzerklärung',
    wTitel: 'Keine Nachrichten oder Daten löschen',
    wKennung: 'Sie möchten keine Nachrichten vom Hotel Mulin erhalten, oder wir sollen Ihre Angaben löschen? ' +
      'Ein Klick genügt.',
    wEmail: 'Sie möchten keine Nachrichten vom Hotel Mulin erhalten, oder wir sollen Ihre Angaben löschen? ' +
      'Geben Sie Ihre E-Mail-Adresse ein und wählen Sie.',
    knopfWiderspruch: 'Keine Nachrichten mehr erhalten',
    knopfLoeschen: 'Nein danke, bitte löschen Sie meine Daten',
    c1Vor: 'Wir verwenden Ihre E-Mail-Adresse auch, um Sie gelegentlich über Angebote des Hotel Mulin ' +
      'zu informieren. Sie können das jederzeit ablehnen, ',
    c1Link: 'auf unserer Seite zum Widerspruch',
    c1Nach: ' oder mit dem Abmeldelink in jeder Nachricht.',
    c2: 'Ja, ich möchte den Newsletter des Hotel Mulin erhalten (vier bis sechs Mal im Jahr, jederzeit abbestellbar).',
    feldOkMit: 'Ihr Gästecode gilt: {rabatt} Prozent auf den nicht erstattbaren Preis.',
    feldOkOhne: 'Ihr Gästecode gilt: der Gästepreis steht beim nicht erstattbaren Preis.',
    feldUnbekannt: 'Diesen Gästecode kennen wir nicht. Bitte prüfen Sie die Eingabe.',
    feldVergeben: 'Dieser Gästecode ist schon vergeben: eine offene Buchung nutzt ihn. Bezahlen Sie diese ' +
      'über den Link in der Mail, oder versuchen Sie es neu, sobald sie verfallen ist.',
    feldAbgelaufen: 'Dieser Gästecode ist abgelaufen.'
  },
  en: {
    seitentitel: 'News from Hotel Mulin | Hotel Mulin Brigels',
    titel: 'News from Hotel Mulin',
    einleitung: 'Four to six messages a year: start of the season, free weeks, offers for regular guests. ' +
      'You confirm the sign-up with one click and can unsubscribe just as easily at any time.',
    dank: 'As a thank you, you receive a personal guest code once you have confirmed.',
    tokenEinleitung: 'Please confirm your sign-up with one click.',
    knopfJa: 'Yes, I would like to receive news from the Mulin',
    knopfBestaetigen: 'Confirm sign-up',
    email: 'Email address',
    emailFehlt: 'Please enter your email address.',
    emailFalsch: 'Please check the email address.',
    laeuft: 'One moment ...',
    sprache: 'Language',
    geltungTitel: 'How the guest code works',
    gEinmal: 'It is valid once, for a booking on hotelmulin.ch and for stays from {ab}.',
    gPreisMit: 'It applies only to the non-refundable rate and lowers it by {rabatt} percent.',
    gPreisOhne: 'It applies only to the non-refundable rate and opens a lower guest rate there.',
    gAus: 'Not included: Fridays and Saturdays in February, the period from {sommer} and the small single room.',
    gFrist: 'You can redeem it for twelve months.',
    gBis: 'You can redeem it until {bis}.',
    zeitraum: '{von} to {bis}',
    angenommen: 'Thank you. If the address is correct, you will receive an email from us in a few minutes. ' +
      'Your sign-up is confirmed only once you click the link in it.',
    code: 'Thank you, your sign-up is confirmed. Your personal guest code:',
    schon: 'You are already signed up, and your guest code has already been issued. If you started a booking ' +
      'with it and have not paid yet, pay for it with the link in the email, or try again once the open ' +
      'booking has expired. Your guest code:',
    eingeloest: 'Your guest code has already been redeemed for a booking. It is valid only once. ' +
      'Thank you for staying with us.',
    unbekannt: 'We do not know this link, or it is no longer valid. You can sign up again here.',
    abgelaufen: 'This link has expired. Please sign up again here, and you will receive a new link.',
    widerspruch: 'Done. You will receive no more messages from Hotel Mulin.',
    geloescht: 'We will delete your details.',
    dienst_aus: 'This is not possible online at the moment. Please write to us at the address in section 1 ' +
      'of the privacy policy and we will take care of it by hand.',
    netzfehler: 'The connection did not work. Please try again in a moment or write to us at the address in ' +
      'section 1 of the privacy policy.',
    kontakt: 'To the privacy policy (in German)',
    wTitel: 'No more messages or delete your details',
    wKennung: 'You would rather not receive messages from Hotel Mulin, or you want us to delete your details? ' +
      'One click is enough.',
    wEmail: 'You would rather not receive messages from Hotel Mulin, or you want us to delete your details? ' +
      'Enter your email address and choose.',
    knopfWiderspruch: 'No more messages',
    knopfLoeschen: 'No thank you, please delete my details',
    c1Vor: 'We also use your email address to tell you now and then about offers from Hotel Mulin. ' +
      'You can decline this at any time ',
    c1Link: 'on our opt-out page',
    c1Nach: ' or with the unsubscribe link in every message.',
    c2: 'Yes, I would like to receive the Hotel Mulin newsletter (four to six times a year, ' +
      'unsubscribe at any time).',
    feldOkMit: 'Your guest code is valid: {rabatt} percent off the non-refundable rate.',
    feldOkOhne: 'Your guest code is valid: the guest rate is shown with the non-refundable rate.',
    feldUnbekannt: 'We do not know this guest code. Please check your entry.',
    feldVergeben: 'This guest code has already been issued: an open booking is using it. Pay for that ' +
      'booking with the link in the email, or try again once it has expired.',
    feldAbgelaufen: 'This guest code has expired.'
  }
};

function sprache(wert) {
  var s = String(wert || '').slice(0, 2).toLowerCase();
  return TEXTE[s] ? s : null;
}

function datum(iso, spr) {
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ''));
  if (!m || Number(m[2]) < 1 || Number(m[2]) > 12) { return ''; }
  var s = sprache(spr) || 'de';
  var monat = MONATE[s][Number(m[2]) - 1];
  return s === 'en' ? Number(m[3]) + ' ' + monat + ' ' + m[1] : Number(m[3]) + '. ' + monat + ' ' + m[1];
}

// Rabattzahl nur aus GELTUNG und nur als ganze Zahl; alles andere zaehlt als leer.
function rabatt() { return /^[1-9][0-9]?$/.test(GELTUNG.rabatt) ? GELTUNG.rabatt : ''; }

function text(schluessel, spr, werte) {
  var t = TEXTE[sprache(spr) || 'de'][schluessel];
  if (typeof t !== 'string') { return ''; }
  var w = { rabatt: rabatt() };
  var k;
  if (werte) { for (k in werte) { if (Object.prototype.hasOwnProperty.call(werte, k)) { w[k] = werte[k]; } } }
  return t.replace(/\{([a-z]+)\}/g, function (ganz, name) { return name in w ? String(w[name]) : ganz; });
}

function rabattText(mit, ohne, spr) { return text(rabatt() ? mit : ohne, spr); }

// Saetze zur Geltung; bis ist gueltigBis der Antwort (JJJJ-MM-TT), sonst die Frist in Monaten.
function geltung(spr, bis) {
  var sommerVon = datum(GELTUNG.sommerVon, spr);
  var sommerBis = datum(GELTUNG.sommerBis, spr);
  if (GELTUNG.sommerVon.slice(0, 4) === GELTUNG.sommerBis.slice(0, 4)) {
    sommerVon = sommerVon.slice(0, sommerVon.lastIndexOf(' '));
  }
  var ende = datum(bis, spr);
  return [
    text('gEinmal', spr, { ab: datum(GELTUNG.aufenthaltAb, spr) }),
    rabattText('gPreisMit', 'gPreisOhne', spr),
    text('gAus', spr, { sommer: text('zeitraum', spr, { von: sommerVon, bis: sommerBis }) }),
    ende ? text('gBis', spr, { bis: ende }) : text('gFrist', spr)
  ];
}

var api = { GELTUNG: GELTUNG, text: text, geltung: geltung, rabattText: rabattText, datum: datum, sprache: sprache };
if (typeof window !== 'undefined') { window.amGastTexte = api; }
if (typeof module !== 'undefined' && module.exports) { module.exports = api; }
})();
