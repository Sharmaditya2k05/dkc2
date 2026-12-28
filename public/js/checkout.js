/* Checkout page: shows the server-priced summary, places the order, opens the payment page. */
(function () {
  'use strict';
  var D = window.DKC;
  var form = document.getElementById('checkout-form');
  if (!form || !D) return;
  var page = D.readJson('page-data') || {};
  var summary = document.getElementById('summary');
  var btn = document.getElementById('pay-btn');
  var errorBox = document.getElementById('checkout-error');
  var items = D.cart.read();
  var busy = false;

  function money(paise) {
    return '₹' + (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
  }
  function row(a, b, cls) {
    var tr = document.createElement('tr');
    if (cls) tr.className = cls;
    var td1 = document.createElement('td'); td1.textContent = a;
    var td2 = document.createElement('td'); td2.className = 'num'; td2.textContent = b;
    tr.appendChild(td1); tr.appendChild(td2);
    return tr;
  }
  function showError(text) {
    errorBox.textContent = text;
    errorBox.hidden = false;
    errorBox.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
  function method() {
    var m = form.querySelector('input[name="method"]:checked');
    return m ? m.value : 'UPI_QR';
  }
  function labelButton(total) {
    var text = method() === 'UPI_QR' ? D.t('pay.placeorder') : D.t('checkout.pay');
    btn.textContent = total ? text + ' · ' + total : text;
  }

  if (!items.length) { window.location.replace(D.url('/cart')); return; }

  var totalText = '';
  D.post('/api/quote', { items: items, lang: D.client.lang }).then(function (r) {
    if (!r.ok) { window.location.replace(D.url('/cart')); return; }
    var q = r.json;
    var table = document.createElement('table');
    table.className = 'lines';
    q.lines.forEach(function (l) {
      var tr = row(l.title + ' × ' + l.qty, money(l.linePaise), 'item');
      if (l.image) {
        var img = document.createElement('img');
        img.src = l.image; img.alt = ''; img.width = 48; img.height = 48;
        tr.firstChild.insertBefore(img, tr.firstChild.firstChild);
      }
      table.appendChild(tr);
    });
    table.appendChild(row(D.t('cart.shipping'), q.shippingPaise ? money(q.shippingPaise) : '—'));
    table.appendChild(row(D.t('cart.total'), money(q.totalPaise), 'total'));
    summary.textContent = '';
    summary.appendChild(table);
    if (q.shippingNote && !q.shippingPaise) {
      var note = document.createElement('p');
      note.className = 'fine';
      note.textContent = q.shippingNote;
      summary.appendChild(note);
    }
    totalText = money(q.totalPaise);
    labelButton(totalText);
    btn.disabled = false;
  }).catch(function () { showError(D.t('checkout.error')); });

  // Clear a field's red highlight as soon as the customer edits it.
  form.addEventListener('input', function (e) {
    var f = e.target.closest && e.target.closest('.field.has-error');
    if (f) f.classList.remove('has-error');
    if (!form.querySelector('.has-error')) errorBox.hidden = true;
  });

  form.addEventListener('change', function (e) {
    if (e.target.name === 'method') labelButton(totalText);
  });

  // Remember the address on this device for the next order.
  var SAVED = 'dkc_customer_v1';
  try {
    var saved = JSON.parse(localStorage.getItem(SAVED) || 'null');
    if (saved) {
      Object.keys(saved).forEach(function (k) { if (form.elements[k] && !form.elements[k].value && k !== 'method') form.elements[k].value = saved[k]; });
      var hint = document.getElementById('saved-hint');
      if (hint) hint.hidden = false;
    }
  } catch (e) { /* ignore */ }

  form.addEventListener('submit', function (e) {
    e.preventDefault();
    if (busy) return;
    errorBox.hidden = true;
    form.querySelectorAll('.has-error').forEach(function (f) { f.classList.remove('has-error'); });
    var customer = {};
    ['name', 'mobile', 'email', 'address1', 'address2', 'city', 'state', 'pincode', 'notes'].forEach(function (k) {
      customer[k] = (form.elements[k].value || '').trim();
    });
    busy = true;
    btn.disabled = true;
    btn.textContent = D.t('checkout.paying');
    var chosen = method();
    D.post('/api/checkout', { items: D.cart.read(), customer: customer, method: chosen, lang: D.client.lang }).then(function (r) {
      var j = r.json || {};
      if (r.status === 400 && j.fields) {
        var first = null;
        Object.keys(j.fields).forEach(function (k) {
          var input = form.elements[k];
          if (input) { input.closest('.field').classList.add('has-error'); first = first || input; }
        });
        if (first) first.focus();
        errorBox.textContent = D.t('checkout.fix');
        errorBox.hidden = false;
        throw new Error('fields');
      }
      if (!j.statusUrl) throw new Error(r.status === 503 ? 'unavailable' : 'failed');
      // The order now exists on the server, so the cart can be emptied.
      try {
        var keep = Object.assign({}, customer); delete keep.notes;
        localStorage.setItem(SAVED, JSON.stringify(keep));
      } catch (err) { /* ignore */ }
      D.cart.clear();
      var statusUrl = D.url(j.statusUrl);
      if (chosen === 'UPI_QR') { window.location.href = statusUrl; return; }
      if (!j.payPageUrl && !j.payForm) { window.location.href = statusUrl + '&c=1'; return; }
      return D.openPayment(page.checkoutJs, j, statusUrl);
    }).catch(function (err) {
      busy = false;
      btn.disabled = false;
      labelButton(totalText);
      if (err && err.message === 'fields') return;
      showError(err && err.message === 'unavailable' ? D.t('checkout.unavailable') : D.t('checkout.error'));
    });
  });
})();
