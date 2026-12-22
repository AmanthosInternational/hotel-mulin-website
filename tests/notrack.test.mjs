// Test switch ?notrack=1 (stress test of 17.12.2026, finding 11; contract in the briefing
// ibe-unbezahlt, order 2026-12-17 rest): ?notrack=1 sets localStorage.amNotrack = '1' and
// plausible_ignore = 'true', ?notrack=0 removes both; while amNotrack is set nothing goes
// to Plausible, Google or Meta; consent texts and logic stay unchanged.
//
// Without a browser: the head of each page runs in order in a small fake DOM (inline
// scripts from the HTML, js/notrack.js, js/consent.js, js/meta.js deferred). The three
// services are stubs that count what would leave the page:
//   Plausible  a stub of the pa-*.js script, built after the script served on 17.12.2026
//              (v37): it starts only via plausible.o or init(), sends the queue, and drops
//              every event while localStorage.plausible_ignore is 'true'
//   Google     every <script> pointing to googletagmanager.com (gtag.js) is a load
//   Meta       every <script> pointing to connect.facebook.net plus every fbq() call
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');
const GA4 = 'G-M82K4CLF9E';
const SEITEN = ['index.html', '404.html', 'datenschutz.html', 'impressum.html', 'agb.html', 'sofortbuchung.html'];

const PLAUSIBLE_STUB = `(function () {
  function senden(name) {
    try { if (window.localStorage.getItem('plausible_ignore') === 'true') { return; } } catch (e) {}
    window.__dienste.plausible.push(name);
  }
  function S() {
    var q = (window.plausible && window.plausible.q) || [];
    senden('pageview');
    for (var i = 0; i < q.length; i++) { senden(q[i][0]); }
    window.plausible = senden;
    window.plausible.init = S;
  }
  window.plausible = window.plausible || {};
  if (window.plausible.o) { S(); }
  window.plausible.init = S;
})();`;

// ---------- fake DOM ----------
function welt({ search = '', speicher = {} } = {}) {
  const dienste = { plausible: [], google: [], meta: [] };
  const daten = new Map(Object.entries(speicher));
  const localStorage = {
    getItem: (k) => (daten.has(k) ? daten.get(k) : null),
    setItem: (k, v) => { daten.set(k, String(v)); },
    removeItem: (k) => { daten.delete(k); },
  };
  const hoerer = {};
  function element(tag) {
    const e = {
      tagName: String(tag).toUpperCase(), attrs: {}, children: [], style: {}, className: '', id: '',
      parentNode: null, src: '', textContent: '', l: {},
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === 'id') this.id = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      appendChild(c) {
        this.children.push(c);
        c.parentNode = this;
        if (c.tagName === 'SCRIPT' && c.src) {
          if (/googletagmanager\.com/.test(c.src)) dienste.google.push(c.src);
          if (/connect\.facebook\.net/.test(c.src)) dienste.meta.push(c.src);
        }
        if (c.nodeType === 3) this.textContent += c.data;
        return c;
      },
      insertBefore(c) { return this.appendChild(c); },
      addEventListener(t, f) { this.l[t] = f; },
    };
    return e;
  }
  const html = element('html');
  const head = element('head');
  const body = element('body');
  html.appendChild(head);
  html.appendChild(body);
  const erstes = element('script');
  head.appendChild(erstes);
  function suche(knoten, id) {
    if (knoten.id === id) return knoten;
    for (const k of knoten.children || []) { const t = suche(k, id); if (t) return t; }
    return null;
  }
  const document = {
    documentElement: html, head, body, cookie: '', readyState: 'complete',
    createElement: element,
    createTextNode: (data) => ({ nodeType: 3, data }),
    getElementById: (id) => suche(html, id),
    getElementsByTagName: (t) => (t === 'script' ? [erstes] : []),
    addEventListener(t, f) { (hoerer[t] = hoerer[t] || []).push(f); },
    dispatchEvent(ev) { (hoerer[ev.type] || []).forEach((f) => f(ev)); return true; },
  };
  class CustomEvent { constructor(type, init) { this.type = type; this.detail = init && init.detail; } }
  const ctx = {
    document, localStorage, CustomEvent, URLSearchParams, JSON, Date, Math, String, Object, Array,
    location: { search, hostname: 'hotelmulin.ch', pathname: '/' },
    console: { info() {}, log() {}, warn() {} },
    __dienste: dienste,
  };
  ctx.window = ctx;
  vm.createContext(ctx);
  return { ctx, dienste, daten, document };
}

// Head of a page in parse order: inline scripts run, local js files run (defer ones after
// the head), the async Plausible script arrives after the synchronous part.
function kopf(seite) {
  const html = lies(seite);
  const k = html.slice(0, html.indexOf('</head>'));
  return [...k.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/g)].map((m) => {
    const attr = m[1];
    const src = (attr.match(/\bsrc="([^"]+)"/) || [])[1] || null;
    return { attr, src, code: m[2], defer: /\bdefer\b/.test(attr), async: /\basync\b/.test(attr) };
  });
}

function seiteLaden(seite, opts) {
  const w = welt(opts);
  const lauf = (code, name) => vm.runInContext(code, w.ctx, { filename: name });
  const spaeter = [];
  let plausibleKommt = false;
  for (const s of kopf(seite)) {
    if (/application\/ld\+json/.test(s.attr)) continue;
    if (!s.src) { lauf(s.code, seite + ' inline'); continue; }
    if (/plausible\.io\/js\//.test(s.src)) { plausibleKommt = true; continue; }
    if (/^https:/.test(s.src)) continue; // Sentry
    const pfad = s.src.replace(/^\.?\//, '').replace(/\?.*$/, '');
    if (pfad === 'js/sentry-init.js') continue;
    if (s.defer || s.async) spaeter.push(pfad); else lauf(lies(pfad), pfad);
  }
  if (plausibleKommt) lauf(PLAUSIBLE_STUB, 'plausible-stub');
  for (const pfad of spaeter) lauf(lies(pfad), pfad);
  return { ...w, lauf };
}

// Events as the booking path sends them: on index.html through gtmPush from js/booking.js,
// on every page also directly (plausible, gtag, amMeta).
function buchungsEreignisse(s, seite) {
  const SRC = lies('js/booking.js');
  const fn = (name) => {
    const a = SRC.indexOf('\nfunction ' + name + '(');
    let i = SRC.indexOf('{', a); let t = 0;
    for (; i < SRC.length; i++) { if (SRC[i] === '{') t++; else if (SRC[i] === '}' && --t === 0) break; }
    return SRC.slice(a + 1, i + 1);
  };
  if (seite === 'index.html') {
    s.lauf(["var PROPERTY_ID = 'MUBRIG';", "var ADS_CONVERSION_ID = 'AW-1';", "var ADS_CONVERSION_LABEL = 'x';",
      fn('plausibleEvent'), fn('ga4Event'), fn('adsEvent'), fn('gtmPush')].join('\n'), 'booking-ausschnitt');
    s.lauf(`gtmPush('search_availability', { location: 'MUBRIG', guests: 2 });
      gtmPush('select_offer', { total_price: 300, currency: 'CHF', rate_name: 'r' });
      gtmPush('begin_checkout', { total_price: 300, currency: 'CHF', rate_name: 'r' });
      gtmPush('payment_completed', { booking_id: 'TEST', total_price: 300, currency: 'CHF' });`, 'ereignisse');
  }
  s.lauf(`if (typeof window.plausible === 'function') window.plausible('test_event', { props: { step: 't' } });
    if (window.amMeta) window.amMeta.event('begin_checkout', { total_price: 100 });`, 'ereignisse-direkt');
}

function zaehle(s) {
  const fbq = s.ctx.fbq;
  return {
    plausible: s.dienste.plausible.length,
    google: s.dienste.google.length,
    meta: s.dienste.meta.length + (fbq && fbq.queue ? fbq.queue.length : 0),
  };
}

function akzeptieren(s) {
  const banner = s.document.getElementById('am-consent-banner');
  assert.ok(banner, 'consent banner shown');
  const knoepfe = [];
  (function sammle(k) { if (k.tagName === 'BUTTON') knoepfe.push(k); (k.children || []).forEach(sammle); })(banner);
  knoepfe.find((b) => /Akzeptieren|Accept/.test(b.textContent)).l.click();
}

// ---------- contract: the switch itself ----------
test('?notrack=1 sets amNotrack and plausible_ignore, ?notrack=0 removes both', () => {
  const an = welt({ search: '?notrack=1' });
  vm.runInContext(lies('js/notrack.js'), an.ctx);
  assert.equal(an.daten.get('amNotrack'), '1');
  assert.equal(an.daten.get('plausible_ignore'), 'true');
  assert.equal(an.ctx.amNotrack, true);
  assert.equal(an.ctx['ga-disable-' + GA4], true, 'Google opt-out set before gtag can load');

  const aus = welt({ search: '?notrack=0', speicher: { amNotrack: '1', plausible_ignore: 'true' } });
  vm.runInContext(lies('js/notrack.js'), aus.ctx);
  assert.equal(aus.daten.has('amNotrack'), false);
  assert.equal(aus.daten.has('plausible_ignore'), false);
  assert.equal(aus.ctx.amNotrack, undefined);
  assert.equal(aus.ctx['ga-disable-' + GA4], undefined);
});

test('the switch holds without the parameter on later pages and ignores other values', () => {
  const spaeter = welt({ search: '?property=MUBRIG', speicher: { amNotrack: '1', plausible_ignore: 'true' } });
  vm.runInContext(lies('js/notrack.js'), spaeter.ctx);
  assert.equal(spaeter.ctx.amNotrack, true);
  const fremd = welt({ search: '?notrack=ja' });
  vm.runInContext(lies('js/notrack.js'), fremd.ctx);
  assert.equal(fremd.ctx.amNotrack, undefined);
  assert.equal(fremd.daten.size, 0, 'nothing stored for an unknown value');
});

test('notrack.js never throws, also without localStorage', () => {
  const w = welt({ search: '?notrack=1' });
  w.ctx.localStorage = { getItem() { throw new Error('blocked'); }, setItem() { throw new Error('blocked'); }, removeItem() {} };
  assert.doesNotThrow(() => vm.runInContext(lies('js/notrack.js'), w.ctx));
  assert.equal(w.ctx.amNotrack, true, 'without storage the URL alone switches this page off');
});

// ---------- order in every page with analytics ----------
for (const seite of SEITEN) {
  test(`${seite}: notrack.js runs synchronously before Plausible, consent.js and the gtag loader`, () => {
    const html = lies(seite);
    const tag = html.match(/<script\b([^>]*)\bsrc="[^"]*js\/notrack\.js(?:\?v=\w+)?"([^>]*)><\/script>/);
    assert.ok(tag, 'notrack.js tag');
    assert.doesNotMatch(tag[1] + tag[2], /\b(defer|async)\b/);
    const pos = html.indexOf(tag[0]);
    for (const spaeter of ['plausible.io/js/', 'window.plausible=window.plausible', 'js/consent.js', 'js/meta.js']) {
      assert.ok(html.indexOf(spaeter) > pos, spaeter + ' after notrack.js');
    }
    if (seite !== 'sofortbuchung.html') {
      assert.ok(html.indexOf("gtag('config'") > pos, 'gtag loader after notrack.js');
      assert.match(html, /if \(geholt \|\| window\.amNotrack\) return;/, 'gtag loader asks the switch');
    }
  });
}

// ---------- without the switch: unchanged ----------
test('without the switch and with consent: Plausible, Google and Meta all receive calls (index)', () => {
  const s = seiteLaden('index.html', { speicher: { am_consent_analytics: 'granted' } });
  buchungsEreignisse(s, 'index.html');
  const n = zaehle(s);
  assert.ok(n.plausible >= 5, 'pageview plus events: ' + n.plausible);
  assert.equal(n.google, 1, 'gtag.js loads once');
  assert.ok(n.meta >= 4, 'pixel script plus init, PageView and events: ' + n.meta);
  assert.equal(s.ctx.amNotrack, undefined);
});

test('without the switch and without a stored choice: Google loads, Meta waits for consent (index)', () => {
  const s = seiteLaden('index.html');
  buchungsEreignisse(s, 'index.html');
  const n = zaehle(s);
  assert.ok(n.plausible >= 5);
  assert.equal(n.google, 1);
  assert.equal(n.meta, 0, 'Meta is strictly opt-in, as before');
  assert.ok(s.document.getElementById('am-consent-banner'), 'banner shown');
});

// ---------- with the switch: zero calls ----------
for (const seite of SEITEN) {
  test(`${seite}: ?notrack=1 with stored consent: zero calls to Plausible, Google and Meta`, () => {
    const s = seiteLaden(seite, { search: '?notrack=1', speicher: { am_consent_analytics: 'granted' } });
    buchungsEreignisse(s, seite);
    assert.deepEqual(zaehle(s), { plausible: 0, google: 0, meta: 0 });
    assert.equal(s.ctx.amMeta.tracking(), null, 'no click ids for the booking');
  });
}

test('switch stored from an earlier page: zero calls without the parameter (index)', () => {
  const s = seiteLaden('index.html', { speicher: { amNotrack: '1', plausible_ignore: 'true', am_consent_analytics: 'granted' } });
  buchungsEreignisse(s, 'index.html');
  assert.deepEqual(zaehle(s), { plausible: 0, google: 0, meta: 0 });
});

test('switch on, banner accepted: consent is stored as before, still zero calls (index)', () => {
  const s = seiteLaden('index.html', { search: '?notrack=1' });
  akzeptieren(s);
  assert.equal(s.ctx.amConsent.get(), 'granted', 'consent logic unchanged');
  assert.equal(s.daten.get('am_consent_analytics'), 'granted');
  buchungsEreignisse(s, 'index.html');
  assert.deepEqual(zaehle(s), { plausible: 0, google: 0, meta: 0 });
});

test('Plausible: the flag alone already silences the script, the switch also stops its start', () => {
  // Only plausible_ignore, as testers set it by hand: the script runs but sends nothing.
  const nurFlag = seiteLaden('index.html', { speicher: { plausible_ignore: 'true' } });
  buchungsEreignisse(nurFlag, 'index.html');
  assert.equal(zaehle(nurFlag).plausible, 0);
  // With the switch the snippet keeps the silent plausible(), so the script never starts.
  const s = seiteLaden('index.html', { search: '?notrack=1' });
  assert.equal(s.ctx.plausible.o, undefined);
  assert.equal(s.ctx.plausible.q, undefined, 'nothing queued');
});

test('?notrack=0 switches back: calls flow again (index)', () => {
  const s = seiteLaden('index.html', { search: '?notrack=0', speicher: { amNotrack: '1', plausible_ignore: 'true', am_consent_analytics: 'granted' } });
  buchungsEreignisse(s, 'index.html');
  const n = zaehle(s);
  assert.ok(n.plausible >= 5 && n.google === 1 && n.meta >= 4, JSON.stringify(n));
});

// ---------- consent stays as it was ----------
test('js/consent.js is byte for byte the file of main before the switch', () => {
  // Pinned 17.12.2026 (main 631b025). The switch only adds; texts and logic of the banner
  // stay in consent.js, which is the same file on the Amanthos websites.
  const hash = createHash('sha256').update(lies('js/consent.js'), 'utf8').digest('hex');
  assert.equal(hash, 'a4a09194cfd94d690824dcd1f21e586ad282a638bb55f0ee9e27bc2a83bca8b0');
});
