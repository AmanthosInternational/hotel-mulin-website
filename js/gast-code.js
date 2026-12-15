/*
 * Bausteine der Buchungsstrecke fuer den Gaestecode, Segment 3 des Bauplans mulin-gaestecode
 * (K4, tests/fixtures/gast-api.json). Noch nirgends eingebunden: die Verdrahtung laedt
 * js/gast-texte.js und danach diese Datei auf beiden Buchungsseiten und setzt die Mount-Punkte
 * ueber dem Buchen-Knopf.
 *
 *   window.amGastcode.form(eingabe)             Code in der Codeform (gross, ohne Leerzeichen und
 *                                               Bindestriche) oder null; die Codeform entscheidet den Weg,
 *                                               jeder andere Code laeuft wie bisher.
 *   window.amGastcode.suchzusatz(eingabe)       '&gastcode=<code>' fuer GET /api/offers oder '';
 *                                               merkt sich den Code dieser Suche.
 *   window.amGastcode.felder()                  Zusatz fuer den Body von POST /api/bookings: gastcode
 *                                               (Code der letzten Suche) und newsletter (nur wenn ein
 *                                               Kaestchen steht, true nur mit Haken des Gastes).
 *   window.amGastcode.hinweis(mount, sprache)   Satz C1 mit Link zum Widerspruch auf /gast.
 *   window.amGastcode.kaestchen(mount, sprache) Kaestchen C2, nie vorangekreuzt; gibt das Feld zurueck.
 *   window.amGastcode.meldung(status, sprache)  Text zum Feld gastcode der Angebotsantwort.
 * Ohne js/gast-texte.js zeichnen hinweis und kaestchen nichts. Stil: ES5 wie booking.js.
 */
(function () {
'use strict';

if (typeof window === 'undefined') { return; }

var CODEFORM = /^MU[2-9A-HJ-NP-Z]{8}$/;
var MELDUNG = { unbekannt: 'feldUnbekannt', vergeben: 'feldVergeben', abgelaufen: 'feldAbgelaufen' };
var stand = { code: null, box: null };

function texte() { return window.amGastTexte || null; }

function leeren(e) { while (e.firstChild) { e.removeChild(e.firstChild); } }

function form(eingabe) {
  if (typeof eingabe !== 'string') { return null; }
  var wert = eingabe.toUpperCase().replace(/[ -]/g, '');
  return CODEFORM.test(wert) ? wert : null;
}

function suchzusatz(eingabe) {
  stand.code = form(eingabe);
  return stand.code ? '&gastcode=' + encodeURIComponent(stand.code) : '';
}

function felder() {
  var f = {};
  if (stand.code) { f.gastcode = stand.code; }
  if (stand.box) { f.newsletter = stand.box.checked === true; }
  return f;
}

function hinweis(mount, sprache) {
  var T = texte();
  if (!mount || !T) { return null; }
  leeren(mount);
  var p = document.createElement('p');
  p.setAttribute('class', 'am-gast-hinweis');
  var a = document.createElement('a');
  a.setAttribute('href', './gast.html' + (T.sprache(sprache) === 'en' ? '?lang=en' : '') + '#widerspruch');
  a.setAttribute('target', '_blank');
  a.setAttribute('rel', 'noopener');
  a.appendChild(document.createTextNode(T.text('c1Link', sprache)));
  p.appendChild(document.createTextNode(T.text('c1Vor', sprache)));
  p.appendChild(a);
  p.appendChild(document.createTextNode(T.text('c1Nach', sprache)));
  mount.appendChild(p);
  return p;
}

function kaestchen(mount, sprache) {
  var T = texte();
  if (!mount || !T) { return null; }
  leeren(mount);
  var label = document.createElement('label');
  label.setAttribute('class', 'am-gast-kaestchen');
  var box = document.createElement('input');
  box.setAttribute('type', 'checkbox');
  box.setAttribute('name', 'newsletter');
  // Guard: nie vorangekreuzt, auch nicht durch wiederhergestellten Formularzustand (Zurueck, Neuladen).
  box.setAttribute('autocomplete', 'off');
  box.removeAttribute('checked');
  box.defaultChecked = false;
  box.checked = false;
  label.appendChild(box);
  label.appendChild(document.createTextNode(T.text('c2', sprache)));
  mount.appendChild(label);
  stand.box = box;
  return box;
}

function meldung(status, sprache) {
  var T = texte();
  if (!T) { return ''; }
  if (status === 'ok') { return T.rabattText('feldOkMit', 'feldOkOhne', sprache); }
  return MELDUNG[status] ? T.text(MELDUNG[status], sprache) : '';
}

window.amGastcode = { form: form, suchzusatz: suchzusatz, felder: felder, hinweis: hinweis, kaestchen: kaestchen,
  meldung: meldung };
})();
