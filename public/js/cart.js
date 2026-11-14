/* Cart page: prices and totals always come from the server (/api/quote). */
(function () {
  'use strict';
  var D = window.DKC;
  var root = document.getElementById('cart-root');
  if (!root || !D) return;

  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'class') n.className = attrs[k];
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }

  function money(paise) {
    var s = (paise / 100).toLocaleString('en-IN', { minimumFractionDigits: paise % 100 ? 2 : 0, maximumFractionDigits: 2 });
    return '₹' + s;
  }
  D.money = money;

  function renderEmpty() {
    root.textContent = '';
    root.appendChild(el('p', { class: 'empty', text: D.t('cart.empty') }));
    root.appendChild(el('p', {}, [el('a', { class: 'btn', href: D.url('/shop'), text: D.t('cart.continue') })]));
  }

  function load() {
    var items = D.cart.read();
    if (!items.length) return renderEmpty();
    D.post('/api/quote', { items: items, lang: D.client.lang }).then(function (r) {
      if (!r.ok) {
        // A product was removed from the shop or the quantity is out of range: drop it and retry.
        if (r.json && r.json.slug) { D.cart.set(r.json.slug, 0); return load(); }
        D.cart.clear();
        return renderEmpty();
      }
      render(r.json);
    }).catch(function () {
      root.textContent = '';
      root.appendChild(el('p', { class: 'form-error', text: D.t('checkout.error') }));
    });
  }

  function render(q) {
    root.textContent = '';
    q.lines.forEach(function (l) {
      var input = el('input', { type: 'number', inputmode: 'numeric', min: '1', max: String(D.client.maxQty), value: String(l.qty), 'aria-label': D.t('product.qty') });
      input.addEventListener('change', function () {
        var v = Math.max(1, Math.min(D.client.maxQty, parseInt(input.value, 10) || 1));
        D.cart.set(l.slug, v);
        load();
      });
      var remove = el('button', { type: 'button', class: 'link-btn', text: D.t('cart.remove') });
      remove.addEventListener('click', function () { D.cart.set(l.slug, 0); load(); });
      root.appendChild(el('div', { class: 'cart-line' }, [
        l.image ? el('img', { src: l.image, alt: '', width: '76', height: '76' }) : el('span'),
        el('div', {}, [
          el('h3', {}, [el('a', { href: D.url('/product/' + l.slug), text: l.title })]),
          el('span', { class: 'muted', text: money(l.unitPaise) }),
          el('div', { class: 'cart-controls' }, [
            el('label', { class: 'qty' }, [
              el('button', { type: 'button', 'data-qty': '-1', 'aria-label': '-', text: '−' }),
              input,
              el('button', { type: 'button', 'data-qty': '1', 'aria-label': '+', text: '+' })
            ]),
            remove
          ])
        ]),
        el('div', { class: 'line-total', text: money(l.linePaise) })
      ]));
    });
    var totals = el('div', { class: 'totals' }, [
      el('div', {}, [el('span', { text: D.t('cart.subtotal') }), el('span', { text: money(q.subtotalPaise) })]),
      el('div', {}, [el('span', { text: D.t('cart.shipping') }), el('span', { text: q.shippingPaise ? money(q.shippingPaise) : '—' })]),
      el('div', { class: 'grand' }, [el('span', { text: D.t('cart.total') }), el('span', { text: money(q.totalPaise) })])
    ]);
    root.appendChild(totals);
    if (q.shippingNote && !q.shippingPaise) root.appendChild(el('p', { class: 'fine', text: q.shippingNote }));
    root.appendChild(el('div', { class: 'btn-row' }, [
      el('a', { class: 'btn btn-gold', href: D.url('/checkout'), text: D.t('cart.checkout') }),
      el('a', { class: 'btn btn-ghost', href: D.url('/shop'), text: D.t('cart.continue') })
    ]));
  }

  load();
})();
