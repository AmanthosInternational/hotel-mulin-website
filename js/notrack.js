/*
 * Test switch for our own visits (stress test of 17.12.2026, finding 11). The same
 * contract holds on all three websites (Mulin, Chalet, Living):
 *
 *   ?notrack=1  sets localStorage.amNotrack = '1' and localStorage.plausible_ignore = 'true'
 *   ?notrack=0  removes both again
 *
 * While amNotrack is set, nothing goes to Plausible, Google or Meta. The switch shows
 * no hint on the page. Consent texts and logic (js/consent.js) stay as they are; the
 * switch only adds to them.
 *
 * Loads SYNCHRONOUSLY in the head, before the Plausible snippet, consent.js and the
 * gtag loader: only so does it act before the first analytics call. ES5, never throws.
 */
(function () {
  'use strict';

  var GA4_ID = 'G-M82K4CLF9E';
  var KEY = 'amNotrack';
  var PLAUSIBLE_KEY = 'plausible_ignore';

  var value = null;
  try { value = new URLSearchParams(window.location.search).get('notrack'); } catch (e) { /* old browser */ }

  // Without storage (blocked in some private modes) the URL alone decides for this page.
  var on = value === '1';
  try {
    if (value === '1') {
      window.localStorage.setItem(KEY, '1');
      window.localStorage.setItem(PLAUSIBLE_KEY, 'true');
    } else if (value === '0') {
      window.localStorage.removeItem(KEY);
      window.localStorage.removeItem(PLAUSIBLE_KEY);
    }
    on = window.localStorage.getItem(KEY) !== null;
  } catch (e) { /* see above */ }

  if (!on) { return; }

  window.amNotrack = true;

  // Google: Google's own opt-out, set before gtag.js could load. The loader in the
  // page head does not fetch gtag.js at all while amNotrack is set, because
  // consent.js lifts this flag again for a visitor who accepted earlier.
  try { window['ga-disable-' + GA4_ID] = true; } catch (e) { /* never throw */ }

  // Plausible: its script drops every event while plausible_ignore is 'true'. On top
  // of that the page gets a silent plausible() here: the snippet keeps it, calls made
  // before the script arrives are never queued, and the script never starts because
  // init() stores no options.
  var silent = function () {};
  silent.init = function () {};
  window.plausible = silent;

  // Meta: js/meta.js reads window.amNotrack and then neither loads the pixel nor
  // sends an event or click ids.
})();
