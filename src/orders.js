'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// File-based order store: one JSON file per order under <dataDir>/orders.
// No database needed, works on any Node host, and is safe when the host runs
// more than one copy of the app (order numbers are claimed with an exclusive create).
function createOrderStore(dataDir, { prefix = 'DKC', firstNumber = 10001 } = {}) {
  const dir = path.join(dataDir, 'orders');
  fs.mkdirSync(dir, { recursive: true });
  const idRe = new RegExp('^' + prefix + '(\\d{4,10})$');
  let nextHint = 0;

  function fileOf(id) {
    if (!idRe.test(id)) return null;
    return path.join(dir, id + '.json');
  }

  function highestNumber() {
    let max = firstNumber - 1;
    for (const f of fs.readdirSync(dir)) {
      const m = idRe.exec(f.replace(/\.json$/, ''));
      if (m && f.endsWith('.json')) max = Math.max(max, Number(m[1]));
    }
    return max;
  }

  function create(data) {
    let n = Math.max(nextHint, highestNumber() + 1);
    for (let tries = 0; tries < 200; tries++, n++) {
      const id = prefix + n;
      const order = Object.assign({ id, token: crypto.randomBytes(16).toString('hex'), createdAt: new Date().toISOString() }, data);
      try {
        fs.writeFileSync(path.join(dir, id + '.json'), JSON.stringify(order, null, 2), { flag: 'wx' });
        nextHint = n + 1;
        return order;
      } catch (e) {
        if (e.code !== 'EEXIST') throw e;
      }
    }
    throw new Error('Could not allocate an order number');
  }

  function get(id) {
    const f = fileOf(id);
    if (!f) return null;
    try {
      return JSON.parse(fs.readFileSync(f, 'utf8'));
    } catch (e) {
      if (e.code === 'ENOENT') return null;
      throw e;
    }
  }

  // Read, change and save an order. fn may return false to skip saving.
  function update(id, fn) {
    const f = fileOf(id);
    const order = get(id);
    if (!order) return null;
    const keep = fn(order);
    if (keep === false) return order;
    order.updatedAt = new Date().toISOString();
    const tmp = f + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(order, null, 2));
    fs.renameSync(tmp, f);
    return order;
  }

  // Newest first.
  function list({ status, limit = 200, offset = 0 } = {}) {
    const ids = fs.readdirSync(dir)
      .filter((f) => f.endsWith('.json') && idRe.test(f.slice(0, -5)))
      .map((f) => f.slice(0, -5))
      .sort((a, b) => Number(idRe.exec(b)[1]) - Number(idRe.exec(a)[1]));
    const out = [];
    let skipped = 0;
    for (const id of ids) {
      const o = get(id);
      if (!o) continue;
      if (status && o.status !== status) continue;
      if (skipped < offset) { skipped++; continue; }
      out.push(o);
      if (out.length >= limit) break;
    }
    return out;
  }

  // "DKC10023-2" -> order DKC10023
  function idFromMerchantOrderId(moid) {
    const m = /^([A-Z]+\d+)-(\d+)$/.exec(String(moid || ''));
    if (!m || !idRe.test(m[1])) return null;
    return { orderId: m[1], attempt: Number(m[2]) };
  }

  return { create, get, update, list, idFromMerchantOrderId, dir };
}

function appendEnquiry(dataDir, enquiry) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.appendFileSync(path.join(dataDir, 'enquiries.jsonl'), JSON.stringify(enquiry) + '\n');
}

function readEnquiries(dataDir, limit = 300) {
  try {
    const lines = fs.readFileSync(path.join(dataDir, 'enquiries.jsonl'), 'utf8').split('\n').filter(Boolean);
    return lines.slice(-limit).reverse().map((l) => { try { return JSON.parse(l); } catch (e) { return null; } }).filter(Boolean);
  } catch (e) {
    if (e.code === 'ENOENT') return [];
    throw e;
  }
}

module.exports = { createOrderStore, appendEnquiry, readEnquiries };
