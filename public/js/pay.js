/* Opens PhonePe's PayPage on top of this site (IFRAME mode). If PhonePe's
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

  // payPageUrl: from our server (PhonePe's redirectUrl). statusUrl: this order's page.
  window.DKC.openPhonePe = function (checkoutJs, payPageUrl, statusUrl) {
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
  };
})();
