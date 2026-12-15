/*
 * Seite /gast (gast.html), Segment 3 des Bauplans mulin-gaestecode, Kontrakt K4
 * (tests/fixtures/gast-api.json). DOM, ES5; Texte aus js/gast-texte.js.
 *
 *   Parameter, einmal gelesen und danach aus der Adresszeile entfernt:
 *     u     Kennung aus einer Mail des Hauses: der Knopf sendet bestaetigen {kennung}
 *     b     Token aus der Bestaetigungsmail: der Knopf sendet bestaetigen {token}
 *     q     Quelle der Anmeldung (eine der Quellen der Fixture), sonst website
 *     lang  de oder en, sonst die gespeicherte Wahl der Website, sonst de
 *   Ohne u und b fragt die Seite nach der Adresse und sendet anmelden {email, quelle, sprache}.
 *   Abschnitt #widerspruch: je ein Knopf fuer Widerspruch und Loeschwunsch, widerspruch
 *   {kennung oder email, loeschen}.
 *   Guard: beim Laden geht keine Anfrage hinaus (Mail-Scanner oeffnen Links); erst ein Klick
 *   sendet genau ein POST. Zustaende tragen die Namen der Fixture (window.amGastSeite.zustand).
 *   Code, Adresse und Token gehen nie in Konsole, Speicher oder Adresszeile.
 */
(function () {
'use strict';

if (typeof window === 'undefined' || !window.amGastTexte) { return; }

// Wie booking.js; tests/dev-server.py schreibt genau diese Zeile auf gleiche Origin um.
var API_BASE = window.HOTELMULIN_API_BASE || 'https://amanthos-website-api.onrender.com';

var T = window.amGastTexte;
var ROUTE = { anmelden: '/api/gast/anmelden', bestaetigen: '/api/gast/bestaetigen', widerspruch: '/api/gast/widerspruch' };
var QUELLEN = ['altgast', 'eigengast', 'website', 'checkin', 'buchung'];
var KENNUNG = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
var TOKEN = /^[A-Za-z0-9._~-]{8,256}$/;
var CODEFORM = /^MU[2-9A-HJ-NP-Z]{8}$/;
var DATUM = /^[0-9]{4}-[0-9]{2}-[0-9]{2}$/;
var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
var SPEICHER = 'hotelmulin_lang';
var ERLEDIGT = { angenommen: 1, code: 1, schon: 1, eingeloest: 1 };

// Zustand der Fixture aus Route, Status und Antwort; alles Unerwartete ist netzfehler.
function zustand(route, status, daten) {
  if (route === ROUTE.bestaetigen) {
    if (status === 404) { return 'unbekannt'; }
    if (status === 410) { return 'abgelaufen'; }
    if (status !== 200 || !daten) { return 'netzfehler'; }
    if (daten.status === 'eingeloest') { return 'eingeloest'; }
    if ((daten.status === 'code' || daten.status === 'schon') && CODEFORM.test(String(daten.code)) &&
        DATUM.test(String(daten.gueltigBis))) { return daten.status; }
    return 'netzfehler';
  }
  if (status === 404) { return 'dienst_aus'; }
  if (route === ROUTE.anmelden && status === 202) { return 'angenommen'; }
  if (route === ROUTE.widerspruch && status === 200) { return 'widerspruch'; }
  return 'netzfehler';
}

function gespeichert() {
  try { return T.sprache(window.localStorage.getItem(SPEICHER)); } catch (e) { return null; }
}

function lesen(suche) {
  var p = { kennung: null, token: null, quelle: 'website', sprache: null }, s;
  try { s = new URLSearchParams(suche || ''); } catch (e) { return p; }
  var u = String(s.get('u') || '').toLowerCase();
  var b = String(s.get('b') || '');
  var q = String(s.get('q') || '').toLowerCase();
  if (KENNUNG.test(u)) { p.kennung = u; }
  if (TOKEN.test(b)) { p.token = b; }
  if (QUELLEN.indexOf(q) >= 0) { p.quelle = q; }
  p.sprache = T.sprache(s.get('lang'));
  return p;
}

var loc = window.location;
var p = lesen(loc.search);
// Kennung und Token sollen weder im Verlauf noch in einem geteilten Link bleiben.
try { if (loc.search) { window.history.replaceState(null, '', loc.pathname + (loc.hash || '')); } } catch (e) { /* bleibt */ }

var sprache = p.sprache || gespeichert() || 'de';
var oben = { zustand: null, daten: null, laeuft: false, email: '' };
var unten = { zustand: null, loeschen: false, laeuft: false, email: '' };
var felder = {};
var mount = document.getElementById('gast');
var wahl = document.getElementById('gastSprache');

function el(tag, klasse, text) {
  var e = document.createElement(tag);
  if (klasse) { e.setAttribute('class', klasse); }
  if (text) { e.appendChild(document.createTextNode(text)); }
  return e;
}

function leeren(e) { while (e.firstChild) { e.removeChild(e.firstChild); } }

function senden(route, body, fertig) {
  try {
    window.fetch(API_BASE + route, { method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body), mode: 'cors', credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })
      .then(function (res) {
        return res.json().then(function (d) { return [res.status, d]; }, function () { return [res.status, null]; });
      })
      .then(function (r) { fertig(zustand(route, r[0], r[1]), r[1]); }, function () { fertig('netzfehler', null); });
  } catch (e) { fertig('netzfehler', null); }
}

// Feld E-Mail mit Label und Fehlertext am Feld (wie js/sofort-buchen.js).
function adressfeld(form, name, wert) {
  var label = el('label', 'gs-feld', T.text('email', sprache));
  var input = document.createElement('input');
  input.setAttribute('type', 'email');
  input.setAttribute('name', 'email');
  input.setAttribute('autocomplete', 'email');
  input.setAttribute('required', '');
  input.setAttribute('aria-describedby', 'gs-' + name + '-fehler');
  input.value = wert;
  var fehler = el('span', 'gs-feldfehler');
  fehler.setAttribute('id', 'gs-' + name + '-fehler');
  fehler.hidden = true;
  label.appendChild(input);
  label.appendChild(fehler);
  form.appendChild(label);
  felder[name] = { input: input, fehler: fehler };
}

// Adresse pruefen; ungueltig heisst Text am Feld, Fokus, kein POST.
function adresse(name) {
  var f = felder[name];
  var wert = String(f.input.value || '').replace(/^\s+|\s+$/g, '');
  leeren(f.fehler);
  if (EMAIL.test(wert)) {
    f.input.removeAttribute('aria-invalid');
    f.fehler.hidden = true;
    return wert;
  }
  f.input.setAttribute('aria-invalid', 'true');
  f.fehler.appendChild(document.createTextNode(T.text(wert ? 'emailFalsch' : 'emailFehlt', sprache)));
  f.fehler.hidden = false;
  try { f.input.focus(); } catch (e) { /* der Text am Feld bleibt */ }
  return null;
}

// Bei Dienst aus und Netzfehler fuehrt ein Link zur Adresse des Hauses (Datenschutzerklaerung, Ziffer 1).
function meldung(block, text, kontakt) {
  var m = el('p', 'gs-meldung');
  m.setAttribute('role', 'alert');
  m.hidden = !text;
  if (text) { m.appendChild(document.createTextNode(text)); }
  if (text && kontakt) {
    var a = el('a', '', T.text('kontakt', sprache));
    a.setAttribute('href', './datenschutz.html');
    m.appendChild(document.createTextNode(' '));
    m.appendChild(a);
  }
  block.appendChild(m);
}

function mitKontakt(z) { return z === 'dienst_aus' || z === 'netzfehler'; }

function geltung(block, bis) {
  var box = el('div', 'gs-geltung');
  box.appendChild(el('h2', 'gs-untertitel', T.text('geltungTitel', sprache)));
  var liste = el('ul', '');
  var saetze = T.geltung(sprache, bis);
  for (var i = 0; i < saetze.length; i++) { liste.appendChild(el('li', '', saetze[i])); }
  box.appendChild(liste);
  block.appendChild(box);
}

function zeichneOben() {
  var block = el('section', 'gs-block gs-anmeldung');
  var z = oben.zustand;
  block.appendChild(el('h1', '', T.text('titel', sprache)));
  if (!ERLEDIGT[z]) {
    block.appendChild(el('p', 'gs-text', T.text(p.token ? 'tokenEinleitung' : 'einleitung', sprache)));
    block.appendChild(el('p', 'gs-text', T.text('dank', sprache)));
  }
  meldung(block, z ? T.text(z, sprache) : '', mitKontakt(z));
  if (z === 'code' || z === 'schon') { block.appendChild(el('p', 'gs-code', oben.daten.code)); }
  if (z !== 'eingeloest' && z !== 'angenommen') { geltung(block, z === 'code' || z === 'schon' ? oben.daten.gueltigBis : null); }
  var form = el('form', 'gs-form');
  form.setAttribute('novalidate', '');
  form.hidden = !!ERLEDIGT[z];
  if (!p.kennung && !p.token) { adressfeld(form, 'oben', oben.email); }
  var knopf = el('button', 'gs-knopf', T.text(oben.laeuft ? 'laeuft' : (p.token ? 'knopfBestaetigen' : 'knopfJa'), sprache));
  knopf.setAttribute('type', 'submit');
  knopf.disabled = oben.laeuft;
  form.appendChild(knopf);
  form.addEventListener('submit', function (ev) {
    if (ev && ev.preventDefault) { ev.preventDefault(); }
    if (oben.laeuft) { return; }
    var route = ROUTE.bestaetigen, body;
    if (p.token) { body = { token: p.token }; }
    else if (p.kennung) { body = { kennung: p.kennung }; }
    else {
      var email = adresse('oben');
      if (!email) { return; }
      route = ROUTE.anmelden;
      body = { email: email, quelle: p.quelle, sprache: sprache };
    }
    oben.laeuft = true;
    knopf.disabled = true;
    leeren(knopf);
    knopf.appendChild(document.createTextNode(T.text('laeuft', sprache)));
    senden(route, body, function (zz, daten) {
      oben.laeuft = false;
      oben.zustand = zz;
      oben.daten = daten;
      // Ein unbekannter oder abgelaufener Link wird verworfen: weiter mit der Adresse.
      if (zz === 'unbekannt' || zz === 'abgelaufen') { p.kennung = null; p.token = null; }
      zeichnen();
    });
  });
  block.appendChild(form);
  return block;
}

function zeichneUnten() {
  var block = el('section', 'gs-block gs-widerspruch');
  block.setAttribute('id', 'widerspruch');
  block.appendChild(el('h2', 'gs-untertitel', T.text('wTitel', sprache)));
  block.appendChild(el('p', 'gs-text', T.text(p.kennung ? 'wKennung' : 'wEmail', sprache)));
  var z = unten.zustand;
  var text = z ? T.text(z, sprache) : '';
  if (z === 'widerspruch' && unten.loeschen) { text += ' ' + T.text('geloescht', sprache); }
  var form = el('form', 'gs-form');
  form.setAttribute('novalidate', '');
  form.hidden = z === 'widerspruch';
  form.addEventListener('submit', function (ev) { if (ev && ev.preventDefault) { ev.preventDefault(); } });
  if (!p.kennung) { adressfeld(form, 'unten', unten.email); }
  var reihe = el('div', 'gs-knoepfe');
  [false, true].forEach(function (loeschen) {
    var knopf = el('button', 'gs-knopf' + (loeschen ? ' gs-knopf-leise' : ''),
      T.text(loeschen ? 'knopfLoeschen' : 'knopfWiderspruch', sprache));
    knopf.setAttribute('type', 'button');
    knopf.disabled = unten.laeuft;
    knopf.addEventListener('click', function () {
      if (unten.laeuft) { return; }
      var body = { loeschen: loeschen };
      if (p.kennung) { body.kennung = p.kennung; }
      else {
        var email = adresse('unten');
        if (!email) { return; }
        body.email = email;
      }
      unten.laeuft = true;
      unten.loeschen = loeschen;
      knopf.disabled = true;
      senden(ROUTE.widerspruch, body, function (zz) {
        unten.laeuft = false;
        unten.zustand = zz;
        zeichnen();
      });
    });
    reihe.appendChild(knopf);
  });
  form.appendChild(reihe);
  block.appendChild(form);
  meldung(block, text, mitKontakt(z));
  return block;
}

function zeichneWahl() {
  if (!wahl) { return; }
  leeren(wahl);
  wahl.setAttribute('role', 'group');
  wahl.setAttribute('aria-label', T.text('sprache', sprache));
  ['de', 'en'].forEach(function (s) {
    var knopf = el('button', '', s.toUpperCase());
    knopf.setAttribute('type', 'button');
    knopf.setAttribute('lang', s);
    knopf.setAttribute('aria-pressed', s === sprache ? 'true' : 'false');
    knopf.addEventListener('click', function () {
      sprache = s;
      try { window.localStorage.setItem(SPEICHER, s); } catch (e) { /* Storage gesperrt */ }
      zeichnen();
    });
    wahl.appendChild(knopf);
  });
}

function zeichnen() {
  // Getippte Adressen ueberleben das Neuzeichnen (Sprachwahl, Antwort).
  if (felder.oben) { oben.email = felder.oben.input.value || ''; }
  if (felder.unten) { unten.email = felder.unten.input.value || ''; }
  felder = {};
  document.title = T.text('seitentitel', sprache);
  try { document.documentElement.setAttribute('lang', sprache); } catch (e) { /* nur Komfort */ }
  zeichneWahl();
  if (!mount) { return; }
  leeren(mount);
  mount.appendChild(zeichneOben());
  var widerspruch = mount.appendChild(zeichneUnten());
  return widerspruch;
}

window.amGastSeite = { zustand: zustand };

var abschnitt = zeichnen();
if (abschnitt && loc.hash === '#widerspruch') {
  try { abschnitt.scrollIntoView({ block: 'start' }); } catch (e) { /* nur Komfort */ }
}
})();
