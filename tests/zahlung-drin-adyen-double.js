/*
 * Double fuer Adyen Web, nur fuer Tests: im Browser liefert es tests/dev-server.py anstelle der
 * echten Datei, in node laden es die Tests zu js/zahlung-drin.js. Es traegt nur, was das Modul
 * nutzt, in der Form der Version 6.51.0: AdyenCheckout(config) gibt ein Promise, Dropin(core, props)
 * hat mount und unmount, onSubmit(zustand, dropin, actions), und eine Weiterleitung in
 * actions.resolve verlaesst die Seite. Kein Kartenfeld, keine Zahlung.
 */
(function () {
  'use strict';
  function Dropin(core, props) { this.core = core; this.props = props || {}; this.knoten = null; }
  Dropin.prototype.mount = function (ziel) {
    var ich = this, knopf = document.createElement('button');
    knopf.type = 'button';
    knopf.className = 'double-zahlen';
    knopf.textContent = 'Double: ' + core(ich).amount.currency + ' ' + (core(ich).amount.value / 100).toFixed(2);
    knopf.addEventListener('click', function () { ich.submit(); });
    ich.knoten = knopf;
    ziel.appendChild(knopf);
    window.setTimeout(function () {
      var karte = (ich.props.paymentMethodsConfiguration || {}).card || {};
      if (karte.onConfigSuccess && !window.__adyenDoubleStumm) { karte.onConfigSuccess({ iframesConfigured: true }); }
      if (ich.props.onReady) { ich.props.onReady(); }
    }, 0);
    return ich;
  };
  Dropin.prototype.unmount = function () {
    if (this.knoten && this.knoten.parentNode) { this.knoten.parentNode.removeChild(this.knoten); }
    this.knoten = null;
    return this;
  };
  Dropin.prototype.submit = function () {
    var daten = {
      paymentMethod: { type: 'scheme', holderName: '' }, browserInfo: { userAgent: 'harness' },
      riskData: { clientData: 'harness' }, origin: window.location.origin,
      clientStateDataIndicator: true, storePaymentMethod: false
    };
    core(this).onSubmit({ data: daten, isValid: true }, this, {
      resolve: function (antwort) {
        if (antwort && antwort.action && antwort.action.type === 'redirect') { window.location.assign(antwort.action.url); }
      },
      reject: function () {}
    });
  };
  function core(d) { return d.core.options; }
  window.AdyenWeb = {
    AdyenCheckout: function (options) {
      if (!options.countryCode) { return Promise.reject(new Error('You must specify a countryCode when initializing checkout.')); }
      return Promise.resolve({ options: options });
    },
    Dropin: Dropin
  };
})();
