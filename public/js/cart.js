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

  // Small inline icons (same drawings as views/partials/icon.ejs).
  var ICONS = {
    trash: 'M4 7h16M9 7V4.500h6V7M6.500 7l1 13h9l1-13M10 11v6M14 11v6',
    minus: 'M5 12h14', plus: 'M12 5v14M5 12h14',
    arrow: 'M4 12h15m-5-5 5 5-5 5',
    basket: 'M3 10h18l-1.800 9.500a1.500 1.500 0 0 1-1.500 1.200H6.300a1.500 1.500 0 0 1-1.500-1.200ZM7.500 10 10 4.500M16.500 10 14 4.500M12 10V6.500M12 6.500c0-2 1.500-3 3.500-3 0 2-1.500 3-3.500 3Z'
  };
  function icon(name, size) {
    var ns = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('width', size || 20); svg.setAttribute('height', size || 20);
    svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('class', 'ic');
    var path = document.createElementNS(ns, 'path');
    path.setAttribute('d', ICONS[name]); path.setAttribute('fill', 'none'); path.setAttribute('stroke', 'currentColor');
    path.setAttribute('stroke-width', '1.600'); path.setAttribute('stroke-linecap', 'round'); path.setAttribute('stroke-linejoin', 'round');
    svg.appendChild(path);
    return svg;
  }

  function renderEmpty() {
    root.textContent = '';
    var shop = el('a', { class: 'btn btn-gold btn-lg', href: D.url('/shop') });
    shop.appendChild(document.createTextNode(D.t('nav.shop') + ' '));
    shop.appendChild(icon('arrow', 20));
    root.appendChild(el('div', { class: 'cart-empty' }, [
      el('span', { class: 'cart-empty-art' }, [icon('basket', 56)]),
      el('h2', { text: D.t('cart.empty') }),
      el('p', { class: 'muted', text: D.t('cart.emptySub') }),
      shop
    ]));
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
    var list = el('div', { class: 'cart-items' });
    q.lines.forEach(function (l) {
      var input = el('input', { type: 'number', inputmode: 'numeric', min: '1', max: String(D.client.maxQty), value: String(l.qty), 'aria-label': D.t('product.qty') });
      input.addEventListener('change', function () {
        var v = Math.max(1, Math.min(D.client.maxQty, parseInt(input.value, 10) || 1));
        D.cart.set(l.slug, v);
        load();
      });
      var minus = el('button', { type: 'button', 'data-qty': '-1', 'aria-label': '-' }, [icon('minus', 16)]);
      var plus = el('button', { type: 'button', 'data-qty': '1', 'aria-label': '+' }, [icon('plus', 16)]);
      var remove = el('button', { type: 'button', class: 'cart-remove', 'aria-label': D.t('cart.remove') + ': ' + l.title, title: D.t('cart.remove') }, [icon('trash', 20)]);
      remove.addEventListener('click', function () { D.cart.set(l.slug, 0); load(); });
      list.appendChild(el('article', { class: 'cart-row' }, [
        el('a', { class: 'cart-thumb', href: D.url('/product/' + l.slug), tabindex: '-1', 'aria-hidden': 'true' },
          [l.image ? el('img', { src: l.image, alt: '', width: '88', height: '88' }) : null]),
        el('div', { class: 'cart-info' }, [
          el('h3', {}, [el('a', { href: D.url('/product/' + l.slug), text: l.title })]),
          el('p', { class: 'muted', text: money(l.unitPaise) + ' ' + D.t('cart.each') + ' · ' + D.t('shop.incl') })
        ]),
        el('label', { class: 'qty' }, [minus, input, plus]),
        el('div', { class: 'cart-line-total', text: money(l.linePaise) }),
        remove
      ]));
    });
    list.appendChild(el('a', { class: 'link-arrow cart-continue', href: D.url('/shop'), text: '← ' + D.t('cart.continue') }));

    var rows = el('dl', { class: 'sum-rows' }, [
      el('div', {}, [el('dt', { text: D.t('cart.subtotal') }), el('dd', { text: money(q.subtotalPaise) })]),
      el('div', {}, [el('dt', { text: D.t('cart.shipping') }), el('dd', { text: q.shippingPaise ? money(q.shippingPaise) : '—' })]),
      el('div', { class: 'grand' }, [el('dt', { text: D.t('cart.total') }), el('dd', { text: money(q.totalPaise) })])
    ]);
    var go = el('a', { class: 'btn btn-gold btn-lg btn-block', href: D.url('/checkout') });
    go.appendChild(document.createTextNode(D.t('cart.checkout') + ' '));
    go.appendChild(icon('arrow', 20));
    var side = el('aside', { class: 'sum-card' }, [
      el('h2', { text: D.t('checkout.summary') }),
      rows,
      q.shippingNote && !q.shippingPaise ? el('p', { class: 'fine', text: q.shippingNote }) : null,
      go,
      el('p', { class: 'fine center', text: D.t('shop.incl') })
    ]);
    root.appendChild(el('div', { class: 'cart-layout' }, [list, side]));
  }

  load();
})();
