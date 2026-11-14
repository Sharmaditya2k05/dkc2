'use strict';
const fs = require('fs');
const path = require('path');

// Loads the product catalogue and site settings from the data folder and
// prices carts. Prices always come from here, never from the browser.
function loadCatalog(dataDir) {
  const products = JSON.parse(fs.readFileSync(path.join(dataDir, 'products.json'), 'utf8'));
  const settings = JSON.parse(fs.readFileSync(path.join(dataDir, 'settings.json'), 'utf8'));
  const bySlug = new Map();
  const byLegacy = new Map();
  for (const p of products) {
    bySlug.set(p.slug, p);
    if (p.legacySlug) byLegacy.set(p.legacySlug, p);
  }
  const collections = [];
  for (const p of products) for (const c of p.collections || []) if (!collections.includes(c)) collections.push(c);

  const maxQty = settings.maxQuantityPerItem || 50;

  function get(slug) {
    return bySlug.get(slug) || null;
  }

  function findLegacy(slug) {
    return byLegacy.get(slug) || bySlug.get(slug) || null;
  }

  function featured() {
    const list = (settings.featured || []).map(get).filter(Boolean);
    return list.length ? list : products.slice(0, 8);
  }

  // items: [{ slug, qty }] -> priced lines and totals, or { error }.
  function quote(items) {
    if (!Array.isArray(items) || items.length === 0) return { error: 'EMPTY_CART' };
    if (items.length > 40) return { error: 'TOO_MANY_ITEMS' };
    const merged = new Map();
    for (const it of items) {
      if (!it || typeof it.slug !== 'string') return { error: 'BAD_ITEM' };
      const qty = Number(it.qty);
      if (!Number.isInteger(qty) || qty < 1 || qty > maxQty) return { error: 'BAD_QUANTITY', slug: it.slug };
      merged.set(it.slug, (merged.get(it.slug) || 0) + qty);
    }
    const lines = [];
    let subtotal = 0;
    for (const [slug, qty] of merged) {
      const p = get(slug);
      if (!p) return { error: 'UNKNOWN_PRODUCT', slug };
      if (!p.available) return { error: 'UNAVAILABLE', slug };
      if (qty > maxQty) return { error: 'BAD_QUANTITY', slug };
      const line = p.pricePaise * qty;
      subtotal += line;
      lines.push({
        slug, title: p.title, qty, unitPaise: p.pricePaise, linePaise: line,
        image: p.images[0] ? p.images[0].thumb : null,
      });
    }
    const sh = settings.shipping || {};
    let shipping = sh.flatPaise || 0;
    if (sh.freeAbovePaise && subtotal >= sh.freeAbovePaise) shipping = 0;
    return { lines, subtotalPaise: subtotal, shippingPaise: shipping, totalPaise: subtotal + shipping };
  }

  return { products, settings, collections, get, findLegacy, featured, quote, maxQty };
}

function formatINR(paise) {
  const rupees = Math.floor(paise / 100);
  const p = paise % 100;
  const s = String(rupees);
  // Indian digit grouping: 12,34,567
  let out = s.length > 3 ? s.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',') + ',' + s.slice(-3) : s;
  if (p) out += '.' + String(p).padStart(2, '0');
  return '₹' + out;
}

module.exports = { loadCatalog, formatINR };
