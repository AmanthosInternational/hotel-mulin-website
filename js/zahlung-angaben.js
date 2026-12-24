/*
 * Auswahl und Angaben des Gasts waehrend der Zahlung in der Seite (window.amZahlungAngaben).
 * Lehnt die Bank ab, oder geht der Gast zurueck oder laedt neu, steht sein Formular wieder da.
 *
 *   merken(seite, auswahl, gast)  beim Start der Zahlung; seite 'start' oder 'sofort', auswahl und
 *                                 gast in der Form der Seite, beide kommen unveraendert zurueck
 *   da()                          true, wenn etwas gemerkt ist
 *   holen(seite)                  { auswahl, gast } oder null: nur nach Neuladen oder Zurueck, und
 *                                 nie, solange ein Zahlversuch offen oder gebucht ist
 *   vergessen()                   nach der Buchung und vor dem Weg ueber den Zahlungslink
 *   kampagne(suche)               die Kampagnenwerte einer Adresse als 'utm_source=...&...'
 *
 * Es sind Personendaten: sie liegen nur in diesem Tab (sessionStorage), hoechstens eine Stunde, und
 * gehen von hier nirgends hin. js/zahlung-drin.js merkt sich weiterhin nur den Vorgang. Ohne Speicher
 * laeuft alles wie ohne diese Datei. Stil: ES5, wie booking.js.
 */
(function () {
'use strict';

var SCHLUESSEL = 'amZahlungAngaben.v1';
var VORGANG = 'amZahlungDrin.v1';  // Speicher von js/zahlung-drin.js, hier nur gelesen
var HALTBAR_MS = 3600000;
// Beim Laden gelesen: js/zahlung-drin.js raeumt die Adresse nach der Rueckkehr von der Bank auf.
var VON_DER_BANK = /[?&]zahlung=/.test(window.location.search);

function jetzt() { return new Date().getTime(); }
function objekt(x) { return !!x && typeof x === 'object'; }

function vergessen() { try { window.sessionStorage.removeItem(SCHLUESSEL); } catch (e) { /* gesperrt */ } }

function lesen() {
  var z = null;
  try { z = JSON.parse(window.sessionStorage.getItem(SCHLUESSEL)); } catch (e) { /* fremder Inhalt oder gesperrt */ }
  if (objekt(z) && z.v === 1 && objekt(z.auswahl) && objekt(z.gast) && jetzt() - z.zeit >= 0 && jetzt() - z.zeit < HALTBAR_MS) return z;
  vergessen();
  return null;
}

// Auch in einem offenen Tab liegt nichts laenger als die Frist.
function ablauf() { setTimeout(lesen, HALTBAR_MS + 1000); }

function merken(seite, auswahl, gast) {
  try {
    window.sessionStorage.setItem(SCHLUESSEL, JSON.stringify({ v: 1, zeit: jetzt(), seite: seite, auswahl: auswahl, gast: gast }));
    ablauf();
  } catch (e) { vergessen(); }
}

// Steht ein Vorgang im Speicher, ist er offen oder gebucht: dann kein ausgefuelltes Formular.
function frei() {
  try {
    var z = JSON.parse(window.localStorage.getItem(VORGANG));
    return !(z && z.vorgang);
  } catch (e) { return false; }
}

function wiederDa() {
  try { return /^(reload|back_forward)$/.test(window.performance.getEntriesByType('navigation')[0].type); }
  catch (e) { return false; }
}

function holen(seite) {
  var z = lesen();
  if (!z || !frei() || VON_DER_BANK) return null;
  if (!wiederDa()) vergessen();  // neu aufgerufen, nicht zurueckgekommen: der Gast beginnt von vorn
  if (!wiederDa() || z.seite !== seite) return null;
  return { auswahl: z.auswahl, gast: z.gast };
}

function kampagne(suche) {
  return String(suche || '').replace(/^\?/, '').split('&').filter(function (t) { return /^(utm_[a-z]+|kampagne)=/.test(t); }).join('&');
}

window.amZahlungAngaben = {
  merken: merken, holen: holen, vergessen: vergessen, kampagne: kampagne, da: function () { return !!lesen(); }
};
if (lesen()) ablauf();
})();
