/* Paytm: posts the browser to Paytm's own payment page.
   PhonePe: opens its PayPage on top of this site (IFRAME mode). If PhonePe's
   script cannot load, falls back to sending the browser to the PayPage. */
(function () {
  'use strict';
  var loading = null;

  function loadScript(src) {
    if (window.PhonePeCheckout && window.PhonePeCheckout.transact) return Promise.resolve();
    if (loading) return loading;
    loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = src;
      s.async = true;
      s.onload = function () {
        if (window.PhonePeCheckout && window.PhonePeCheckout.transact) resolve();
        else reject(new Error('PhonePe checkout did not initialise'));
      };
      s.onerror = function () { loading = null; reject(new Error('PhonePe checkout failed to load')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  // form: { action, fields } from our server. Paytm sends the customer back to the order page.
  function postTo(form, statusUrl) {
    // Pressing Back on Paytm's page should land on the order, ready to pay again.
    window.history.replaceState(null, '', statusUrl + '&c=1');
    window.addEventListener('pageshow', function (e) { if (e.persisted) window.location.reload(); });
    var f = document.createElement('form');
    f.method = 'post';
    f.action = form.action;
    f.hidden = true;
    Object.keys(form.fields).forEach(function (k) {
      var i = document.createElement('input');
      i.type = 'hidden';
      i.name = k;
      i.value = form.fields[k];
      f.appendChild(i);
    });
    document.body.appendChild(f);
    f.submit();
  }

  // pay: the server's answer, with either payForm (Paytm) or payPageUrl (PhonePe).
  window.DKC.openPayment = function (checkoutJs, pay, statusUrl) {
    if (pay.payForm) { postTo(pay.payForm, statusUrl); return Promise.resolve(); }
    return openPhonePe(checkoutJs, pay.payPageUrl, statusUrl);
  };

  // payPageUrl: from our server (PhonePe's redirectUrl). statusUrl: this order's page.
  function openPhonePe(checkoutJs, payPageUrl, statusUrl) {
    var done = false;
    function finish(cancelled) {
      if (done) return;
      done = true;
      window.location.href = statusUrl + (cancelled ? '&c=1' : '');
    }
    if (!checkoutJs) { window.location.href = payPageUrl; return Promise.resolve(); }
    return loadScript(checkoutJs).then(function () {
      window.PhonePeCheckout.transact({
        tokenUrl: payPageUrl,
        type: 'IFRAME',
        callback: function (response) { finish(response === 'USER_CANCEL'); }
      });
    }).catch(function () {
      // Redirect mode: PhonePe sends the customer back to the order page afterwards.
      window.location.href = payPageUrl;
    });
  }
})();
