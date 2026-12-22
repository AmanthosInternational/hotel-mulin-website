// Own terms and conditions: page, reference above the last button, footer.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const wurzel = join(dirname(fileURLToPath(import.meta.url)), '..');
const lies = (p) => readFileSync(join(wurzel, p), 'utf8');

test('page names the operating company and carries both languages', () => {
  const s = lies('agb.html');
  assert.match(s, /Amanthos Hotel AG, Früemattli 1, 6404 Greppen/);
  assert.match(s, /<section lang="en" id="en">/);
  assert.equal(s.match(/<h2>\d+\. /g).length, 22, '11 sections in each language');
  assert.doesNotMatch(s, /Datum der Freigabe|\*\*|Wie Fassung/);
});

test('reference above the last button opens a new tab, so the booking stays open', () => {
  const s = lies('index.html');
  const i = s.indexOf('id="payTerms"'), knopf = s.indexOf('id="confirmBookingBtn"');
  assert.ok(i > 0 && i < knopf);
  assert.match(s.slice(i, knopf), /href="\.\/agb\.html" target="_blank" rel="noopener"/);
  for (const l of ['de', 'en']) assert.ok(JSON.parse(lies(`locales/${l}.json`)).booking.terms_note, l);
  assert.match(lies('js/sofort-buchen.js'), /agb\.href = '\.\/agb\.html'; agb\.target = '_blank'/);
});

test('footer of every page links the terms', () => {
  for (const p of ['index.html', 'sofortbuchung.html', 'gast.html', 'impressum.html', 'datenschutz.html', 'agb.html']) {
    assert.match(lies(p).slice(lies(p).lastIndexOf('<footer')), /href="\.\/agb\.html"/, p);
  }
  assert.ok(existsSync(join(wurzel, 'agb.html')));
});
