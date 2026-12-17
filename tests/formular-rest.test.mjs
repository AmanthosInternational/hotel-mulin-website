// Rest of the stress test of 17.12.2026 for Mulin (findings 9 and 12, order F4):
// - link text "hier" in the guest code hint (Lighthouse link-text on the form view),
// - hero h1 measured against the form that covers it (Lighthouse color-contrast 1.22),
// - cookie banner on phones covering "SUCHEN" (only position and size).
// Without a browser; the browser measurements are in the PR.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import vm from 'node:vm';

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (pfad) => readFileSync(join(WURZEL, pfad), 'utf8');

function schneide(src, name) {
  const a = src.indexOf('\nfunction ' + name + '(');
  assert.ok(a >= 0, 'function ' + name);
  let i = src.indexOf('{', a); let t = 0;
  for (; i < src.length; i++) { if (src[i] === '{') t++; else if (src[i] === '}' && --t === 0) break; }
  return src.slice(a + 1, i + 1);
}

// ---------- link text ----------
// Generic link texts as Lighthouse's link-text audit lists them (subset, de and en).
const GENERISCH = ['hier', 'hier klicken', 'klicke hier', 'mehr', 'mehr erfahren', 'weiterlesen', 'link',
  'here', 'click here', 'click this', 'more', 'learn more', 'read more', 'go', 'this', 'start', 'right here'];

function texte() {
  const ctx = {};
  ctx.window = ctx;
  vm.createContext(ctx);
  vm.runInContext(lies('js/gast-texte.js'), ctx);
  return (k, s) => ctx.amGastTexte.text(k, s);
}

test('guest code hint: the link names its target instead of "hier" / "here"', () => {
  const t = texte();
  for (const s of ['de', 'en']) {
    const link = t('c1Link', s).trim().toLowerCase();
    assert.ok(!GENERISCH.includes(link), s + ': ' + link);
    assert.ok(link.split(/\s+/).length >= 3, s + ': at least three words');
  }
});

test('guest code hint: the sentence still offers both ways to decline', () => {
  const t = texte();
  const satz = (s) => t('c1Vor', s) + t('c1Link', s) + t('c1Nach', s);
  assert.equal(satz('de'), 'Wir verwenden Ihre E-Mail-Adresse auch, um Sie gelegentlich über Angebote des Hotel Mulin ' +
    'zu informieren. Sie können das jederzeit ablehnen, auf unserer Seite zum Widerspruch oder mit dem ' +
    'Abmeldelink in jeder Nachricht.');
  assert.equal(satz('en'), 'We also use your email address to tell you now and then about offers from Hotel Mulin. ' +
    'You can decline this at any time on our opt-out page or with the unsubscribe link in every message.');
});

test('every page loading js/gast-texte.js carries the new cache key', () => {
  for (const seite of ['index.html', 'sofortbuchung.html', 'gast.html']) {
    assert.match(lies(seite), /js\/gast-texte\.js\?v=20261217hinweis"/, seite);
  }
});

// ---------- hero under the content ----------
function heroLauf(scrollY, offsetTop) {
  const klassen = new Set();
  const ctx = {
    window: { scrollY },
    hero: { classList: { toggle(k, an) { if (an) klassen.add(k); else klassen.delete(k); } } },
    revealWrapper: { offsetTop },
  };
  vm.createContext(ctx);
  vm.runInContext(schneide(lies('js/app.js'), 'updateHeroCovered') + '\nupdateHeroCovered();', ctx);
  return klassen.has('hero-covered');
}

test('hero: covered only once the content has reached the top of the view', () => {
  assert.equal(heroLauf(0, 900), false, 'top of the page');
  assert.equal(heroLauf(899, 900), false, 'one pixel of hero still visible');
  assert.equal(heroLauf(900, 900), true, 'fully covered');
  assert.equal(heroLauf(2400, 900), true, 'form view');
});

test('hero: rule in source and shipped stylesheet, bundle rebuilt, cache keys raised', () => {
  assert.match(lies('css/style.css'), /\.hero\.hero-covered > \.container\{opacity:0\}/);
  assert.match(lies('css/style.min.css'), /\.hero\.hero-covered>\.container\{opacity:0\}/);
  const bundle = lies('js/app.min.js');
  assert.ok(bundle.includes('hero-covered') && bundle.includes('revealWrapper'), 'app.min.js rebuilt');
  const index = lies('index.html');
  assert.match(index, /js\/app\.min\.js\?v=20261217hero"/);
  assert.equal(index.match(/css\/style\.min\.css\?v=20261217banner"/g).length, 2, 'preload and stylesheet');
  for (const seite of ['datenschutz.html', 'impressum.html']) {
    assert.match(lies(seite), /css\/style\.min\.css\?v=20261217banner"/, seite);
  }
});

// ---------- cookie banner on phones ----------
test('banner on phones: at the top below the navigation, overriding consent.js by id', () => {
  const min = lies('css/style.min.css');
  const block = min.slice(min.lastIndexOf('@media (max-width:600px){#am-consent-banner'));
  assert.ok(block.startsWith('@media (max-width:600px){#am-consent-banner.am-consent{'), 'phone rule');
  assert.match(block, /#am-consent-banner\.am-consent\{top:5rem;bottom:auto;/, 'top instead of bottom');
  // The navigation is 76 px high at the top of the page (measured 17.12.2026), 5rem = 80 px.
  assert.match(lies('css/style.css'), /#am-consent-banner\.am-consent\{top:5rem;bottom:auto;/);
  // consent.js keeps its own rule (fixed at the bottom); the id makes ours win.
  assert.match(lies('js/consent.js'), /\.am-consent\{position:fixed;left:0;right:0;bottom:0;/);
});

test('banner: texts, buttons and the privacy link are untouched', () => {
  const consent = lies('js/consent.js');
  for (const s of ['Akzeptieren', 'Ablehnen', 'Datenschutz', 'Accept', 'Decline', 'Privacy']) {
    assert.ok(consent.includes(`'${s}'`), s);
  }
  const css = lies('css/style.css').slice(lies('css/style.css').indexOf('Cookie banner on phones'));
  assert.doesNotMatch(css, /display:\s*none|visibility|content:/, 'nothing hidden, no text added');
});
