/* Shared behaviour for every page: cart storage, menu, videos, galleries. */
(function () {
  'use strict';

  function readJson(id) {
    var el = document.getElementById(id);
    if (!el) return null;
    try { return JSON.parse(el.textContent); } catch (e) { return null; }
  }
  var client = readJson('client-data') || { lang: 'en', base: '', strings: {}, maxQty: 50 };
  var KEY = 'dkc_cart_v1';

  var cart = {
    read: function () {
      try {
        var v = JSON.parse(localStorage.getItem(KEY) || '[]');
        if (!Array.isArray(v)) return [];
        return v.filter(function (i) { return i && typeof i.slug === 'string' && i.qty > 0; });
      } catch (e) { return []; }
    },
    write: function (items) {
      try { localStorage.setItem(KEY, JSON.stringify(items)); } catch (e) { /* private mode */ }
      cart.badge();
    },
    add: function (slug, qty) {
      var items = cart.read();
      var found = items.filter(function (i) { return i.slug === slug; })[0];
      if (found) found.qty = Math.min(client.maxQty, found.qty + qty);
      else items.push({ slug: slug, qty: Math.min(client.maxQty, qty) });
      cart.write(items);
    },
    set: function (slug, qty) {
      var items = cart.read().map(function (i) { return i.slug === slug ? { slug: slug, qty: qty } : i; })
        .filter(function (i) { return i.qty > 0; });
      cart.write(items);
    },
    clear: function () { cart.write([]); },
    count: function () { return cart.read().reduce(function (n, i) { return n + i.qty; }, 0); },
    badge: function () {
      var n = cart.count();
      document.querySelectorAll('[data-cart-count]').forEach(function (el) {
        el.textContent = String(n);
        el.hidden = n === 0;
      });
    }
  };

  var toastTimer;
  function toast(text, linkText, href) {
    var el = document.getElementById('toast');
    if (!el) return;
    el.textContent = text;
    if (linkText) {
      var a = document.createElement('a');
      a.href = href;
      a.textContent = linkText;
      el.appendChild(a);
    }
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4000);
  }

  function post(url, body) {
    return fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }).then(function (res) {
      return res.json().catch(function () { return {}; }).then(function (json) {
        return { ok: res.ok, status: res.status, json: json };
      });
    });
  }

  window.DKC = {
    client: client, cart: cart, toast: toast, post: post, readJson: readJson,
    t: function (k) { return client.strings[k] || k; },
    url: function (p) { return client.base + p; }
  };

  cart.badge();
  window.addEventListener('storage', function (e) { if (e.key === KEY) cart.badge(); });

  // Mobile menu
  var toggle = document.querySelector('.nav-toggle');
  var nav = document.getElementById('site-nav');
  if (toggle && nav) {
    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  }

  // Language menu: close on a click elsewhere or on Escape
  var langMenu = document.querySelector('.lang-menu');
  if (langMenu) {
    document.addEventListener('click', function (e) {
      if (langMenu.open && !langMenu.contains(e.target)) langMenu.open = false;
    });
    langMenu.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && langMenu.open) {
        langMenu.open = false;
        langMenu.querySelector('summary').focus();
      }
    });
  }

  document.addEventListener('click', function (e) {
    // Add to cart
    var add = e.target.closest('[data-add-to-cart]');
    if (add) {
      var qty = 1;
      var from = add.getAttribute('data-qty-from');
      if (from) {
        var input = document.querySelector(from);
        qty = Math.max(1, Math.min(client.maxQty, parseInt(input && input.value, 10) || 1));
      }
      cart.add(add.getAttribute('data-add-to-cart'), qty);
      var then = add.getAttribute('data-then');
      if (then) { window.location.href = then; return; }
      toast(window.DKC.t('product.added'), window.DKC.t('product.viewcart'), window.DKC.url('/cart'));
      return;
    }
    // Quantity stepper
    var step = e.target.closest('[data-qty]');
    if (step) {
      var box = step.parentNode.querySelector('input');
      var v = (parseInt(box.value, 10) || 1) + parseInt(step.getAttribute('data-qty'), 10);
      box.value = String(Math.max(1, Math.min(client.maxQty, v)));
      box.dispatchEvent(new Event('change', { bubbles: true }));
      return;
    }
    // YouTube: load the player only when asked
    var yt = e.target.closest('[data-yt]');
    if (yt) {
      var id = yt.getAttribute('data-yt');
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
      var frame = document.createElement('iframe');
      frame.src = 'https://www.youtube-nocookie.com/embed/' + id + '?autoplay=1&rel=0';
      frame.title = yt.getAttribute('aria-label') || 'Video';
      frame.allow = 'accelerometer; autoplay; encrypted-media; picture-in-picture; fullscreen';
      frame.allowFullscreen = true;
      yt.parentNode.replaceChild(frame, yt);
      return;
    }
    // Copy text
    var copy = e.target.closest('[data-copy]');
    if (copy) {
      var src = document.querySelector(copy.getAttribute('data-copy'));
      if (src && navigator.clipboard) {
        navigator.clipboard.writeText(src.textContent.trim()).then(function () { copy.textContent = 'Copied'; });
      }
      return;
    }
    // Product gallery thumbnails swap the main image (the lightbox still opens from the main image)
    var thumb = e.target.closest('[data-thumb]');
    if (thumb) {
      e.preventDefault();
      var main = document.getElementById('gallery-main');
      if (main) {
        main.src = thumb.getAttribute('href');
        main.parentNode.setAttribute('href', thumb.getAttribute('href'));
        document.querySelectorAll('[data-thumb]').forEach(function (t) { t.classList.toggle('is-on', t === thumb); });
      }
      return;
    }
    // Lightbox
    var lb = e.target.closest('a[data-lightbox]');
    if (lb) {
      e.preventDefault();
      openLightbox(lb);
    }
  });

  function openLightbox(link) {
    var group = link.getAttribute('data-lightbox');
    var seen = {};
    var links = Array.prototype.filter.call(document.querySelectorAll('a[data-lightbox="' + group + '"]'), function (a) {
      var h = a.getAttribute('href');
      if (seen[h]) return false;
      seen[h] = true;
      return true;
    });
    var hrefs = links.map(function (a) { return a.getAttribute('href'); });
    var index = Math.max(0, hrefs.indexOf(link.getAttribute('href')));
    var box = document.createElement('div');
    box.className = 'lightbox';
    box.setAttribute('role', 'dialog');
    box.setAttribute('aria-modal', 'true');
    var img = document.createElement('img');
    var count = document.createElement('div');
    count.className = 'lb-count';
    function btn(cls, label, text) {
      var b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.setAttribute('aria-label', label); b.textContent = text;
      return b;
    }
    var close = btn('lb-close', window.DKC.t('common.close'), '×');
    var prev = btn('lb-prev', 'Previous', '‹');
    var next = btn('lb-next', 'Next', '›');
    function show(i) {
      index = (i + hrefs.length) % hrefs.length;
      img.src = hrefs[index];
      var im = links[index].querySelector('img');
      img.alt = im ? im.alt : '';
      count.textContent = hrefs.length > 1 ? (index + 1) + ' / ' + hrefs.length : '';
    }
    function shut() {
      document.removeEventListener('keydown', onKey);
      box.remove();
      document.body.style.overflow = '';
      link.focus();
    }
    function onKey(e) {
      if (e.key === 'Escape') shut();
      if (e.key === 'ArrowLeft') show(index - 1);
      if (e.key === 'ArrowRight') show(index + 1);
    }
    close.addEventListener('click', shut);
    prev.addEventListener('click', function () { show(index - 1); });
    next.addEventListener('click', function () { show(index + 1); });
    box.addEventListener('click', function (e) { if (e.target === box) shut(); });
    box.appendChild(img); box.appendChild(close);
    if (hrefs.length > 1) { box.appendChild(prev); box.appendChild(next); }
    box.appendChild(count);
    document.body.appendChild(box);
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKey);
    show(index);
    close.focus();
  }

  // Kisan Sevak list: filter by state and by text.
  document.querySelectorAll('[data-list-filter]').forEach(function (bar) {
    var list = document.querySelector(bar.getAttribute('data-list-filter'));
    if (!list) return;
    var stateSel = bar.querySelector('[data-filter-state]');
    var text = bar.querySelector('[data-filter-text]');
    var none = document.querySelector('[data-filter-empty]');
    var run = function () {
      var st = stateSel ? stateSel.value : '';
      var q = text ? text.value.trim().toLowerCase() : '';
      var shown = 0;
      list.querySelectorAll('[data-state]').forEach(function (card) {
        var ok = (!st || card.getAttribute('data-state') === st) && (!q || card.getAttribute('data-text').indexOf(q) > -1);
        card.hidden = !ok;
        if (ok) shown++;
      });
      if (none) none.hidden = shown > 0;
    };
    if (stateSel) stateSel.addEventListener('change', run);
    if (text) text.addEventListener('input', run);
  });

  // Shop filter and search
  var grid = document.getElementById('shop-grid');
  if (grid) {
    var search = document.getElementById('shop-search');
    var empty = document.getElementById('shop-empty');
    var active = '';
    var apply = function () {
      var q = (search.value || '').trim().toLowerCase();
      var shown = 0;
      grid.querySelectorAll('[data-product]').forEach(function (card) {
        var okQ = !q || card.getAttribute('data-title').indexOf(q) > -1;
        var okC = !active || card.getAttribute('data-collections').split('|').indexOf(active) > -1;
        card.hidden = !(okQ && okC);
        if (okQ && okC) shown++;
      });
      empty.hidden = shown > 0;
    };
    search.addEventListener('input', apply);
    // A search sent from another page (for example the 404 page) arrives as ?q=.
    var sent = new URLSearchParams(window.location.search).get('q');
    if (sent) { search.value = sent.slice(0, 60); apply(); }
    document.querySelectorAll('[data-filter]').forEach(function (chip) {
      chip.addEventListener('click', function () {
        active = chip.getAttribute('data-filter');
        document.querySelectorAll('[data-filter]').forEach(function (c) { c.classList.toggle('is-on', c === chip); });
        apply();
      });
    });
    // Sort by price; "Popular" puts the cards back in their original order.
    var sort = document.getElementById('shop-sort');
    var cards = Array.prototype.slice.call(grid.querySelectorAll('[data-product]'));
    if (sort) sort.addEventListener('change', function () {
      var list = cards.slice();
      var price = function (c) { return parseInt(c.getAttribute('data-price'), 10) || 0; };
      if (sort.value === 'low') list.sort(function (a, b) { return price(a) - price(b); });
      if (sort.value === 'high') list.sort(function (a, b) { return price(b) - price(a); });
      list.forEach(function (c) { grid.appendChild(c); });
    });
    var clear = document.getElementById('shop-clear');
    if (clear) clear.addEventListener('click', function () {
      search.value = '';
      active = '';
      document.querySelectorAll('[data-filter]').forEach(function (c) { c.classList.toggle('is-on', !c.getAttribute('data-filter')); });
      apply();
      search.focus();
    });
  }
})();
