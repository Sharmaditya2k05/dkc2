/* Order page: waits for the payment result and lets the customer pay again. */
(function () {
  'use strict';
  var D = window.DKC;
  var page = D && D.readJson('page-data');
  if (!page) return;
  var statusUrl = D.url('/order/' + page.orderId) + '?k=' + encodeURIComponent(page.k);
  var api = '/api/order/' + page.orderId + '/status?k=' + encodeURIComponent(page.k);

  // While the gateway is still confirming, ask the server every few seconds.
  if (page.state === 'pending' || page.state === 'verifying') {
    var tries = 0;
    var max = page.state === 'pending' ? 60 : 400;
    var gap = page.state === 'pending' ? 3000 : 20000;
    var timer = setInterval(function () {
      tries++;
      fetch(api, { cache: 'no-store' }).then(function (r) { return r.json(); }).then(function (j) {
        if (j.state && j.state !== page.state) {
          clearInterval(timer);
          window.location.replace(statusUrl);
        } else if (tries >= max) {
          clearInterval(timer);
          // Still open after three minutes: show the pay options so the customer is not stuck.
          if (page.state === 'pending') window.location.replace(statusUrl + '&c=1');
        }
      }).catch(function () { /* keep trying */ });
    }, gap);
  }

  var retry = document.getElementById('retry-pay');
  if (retry) {
    var errorBox = document.getElementById('pay-error');
    var label = retry.textContent;
    retry.addEventListener('click', function () {
      retry.disabled = true;
      retry.textContent = D.t('checkout.paying');
      errorBox.hidden = true;
      D.post('/api/order/' + page.orderId + '/pay?k=' + encodeURIComponent(page.k), {}).then(function (r) {
        if (r.status === 409) { window.location.replace(statusUrl); return; }
        if (!r.ok || (!r.json.payPageUrl && !r.json.payForm)) throw new Error('failed');
        return D.openPayment(page.checkoutJs, r.json, statusUrl);
      }).catch(function () {
        retry.disabled = false;
        retry.textContent = label;
        errorBox.textContent = D.t('checkout.error');
        errorBox.hidden = false;
      });
    });
  }
})();
