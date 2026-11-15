'use strict';
const crypto = require('crypto');

// Order store: one JSON document per order ("orders/DKC10001.json") in the
// storage backend (a folder on disk, or a private Vercel Blob store).
// No database needed. Order numbers are claimed with an exclusive create, so
// two copies of the app can never hand out the same number.
function createOrderStore(storage, { prefix = 'DKC', firstNumber = 10001 } = {}) {
  const idRe = new RegExp('^' + prefix + '(\\d{4,10})$');
  const keyOf = (id) => 'orders/' + id + '.json';
  const numberOf = (id) => Number(idRe.exec(id)[1]);
  let nextHint = 0;

  // All order ids, newest first.
  async function ids() {
    const keys = await storage.keys('orders/');
    return keys
      .map((k) => k.slice('orders/'.length, -'.json'.length))
      .filter((id) => idRe.test(id))
      .sort((a, b) => numberOf(b) - numberOf(a));
  }

  async function create(data) {
    const all = await ids();
    let n = Math.max(nextHint, all.length ? numberOf(all[0]) + 1 : firstNumber);
    for (let tries = 0; tries < 200; tries++, n++) {
      const id = prefix + n;
      const order = Object.assign({ id, token: crypto.randomBytes(16).toString('hex'), createdAt: new Date().toISOString() }, data);
      if (await storage.putNew(keyOf(id), JSON.stringify(order, null, 2))) {
        nextHint = n + 1;
        return order;
      }
    }
    throw new Error('Could not allocate an order number');
  }

  async function get(id) {
    if (!idRe.test(String(id))) return null;
    const doc = await storage.read(keyOf(id));
    return doc ? JSON.parse(doc.text) : null;
  }

  // Read, change and save an order. fn may return false to skip saving.
  // If someone else saved the order in between, the change is re-applied to
  // the fresh copy, so fn must only depend on the order it is given.
  async function update(id, fn) {
    if (!idRe.test(String(id))) return null;
    for (let tries = 0; ; tries++) {
      const doc = await storage.read(keyOf(id));
      if (!doc) return null;
      const order = JSON.parse(doc.text);
      if (fn(order) === false) return order;
      order.updatedAt = new Date().toISOString();
      try {
        await storage.write(keyOf(id), JSON.stringify(order, null, 2), doc.etag);
        return order;
      } catch (e) {
        if (e.code !== 'CONFLICT' || tries >= 4) throw e;
      }
    }
  }

  // Newest first. maxScan limits how many orders are opened in total.
  async function list({ status, limit = 200, offset = 0, maxScan = Infinity } = {}) {
    const all = (await ids()).slice(0, maxScan);
    const out = [];
    let skipped = 0;
    for (let i = 0; i < all.length && out.length < limit; i += 20) {
      const batch = await Promise.all(all.slice(i, i + 20).map((id) => get(id)));
      for (const o of batch) {
        if (!o) continue;
        if (status && o.status !== status) continue;
        if (skipped < offset) { skipped++; continue; }
        out.push(o);
        if (out.length >= limit) break;
      }
    }
    return out;
  }

  // "DKC10023-2" -> order DKC10023
  function idFromMerchantOrderId(moid) {
    const m = /^([A-Z]+\d+)-(\d+)$/.exec(String(moid || ''));
    if (!m || !idRe.test(m[1])) return null;
    return { orderId: m[1], attempt: Number(m[2]) };
  }

  return { create, get, update, list, idFromMerchantOrderId };
}

// Contact-form enquiries: one small document each, named by time so that
// sorting the names gives the order they arrived in.
async function appendEnquiry(storage, enquiry) {
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  for (let tries = 0; tries < 5; tries++) {
    const key = 'enquiries/' + stamp + '-' + crypto.randomBytes(3).toString('hex') + '.json';
    if (await storage.putNew(key, JSON.stringify(enquiry))) return;
  }
  throw new Error('Could not save the enquiry');
}

async function readEnquiries(storage, limit = 300) {
  const keys = (await storage.keys('enquiries/')).sort().reverse().slice(0, limit);
  const out = [];
  for (let i = 0; i < keys.length; i += 20) {
    const docs = await Promise.all(keys.slice(i, i + 20).map((k) => storage.read(k)));
    for (const d of docs) {
      try { if (d) out.push(JSON.parse(d.text)); } catch (e) { /* skip a damaged entry */ }
    }
  }
  return out;
}

module.exports = { createOrderStore, appendEnquiry, readEnquiries };
