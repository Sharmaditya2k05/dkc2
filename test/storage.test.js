'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const {
  createStorage, createFileBackend, createBlobBackend, createMemoryBackend, ConflictError,
} = require('../src/storage');
const { createOrderStore, appendEnquiry, readEnquiries } = require('../src/orders');
const { createApp } = require('../src/app');
const { customer } = require('./helpers');

// Behaves like @vercel/blob for the calls the site makes.
function fakeBlobSdk() {
  class BlobNotFoundError extends Error {}
  class BlobPreconditionFailedError extends Error {}
  const blobs = new Map();
  const calls = [];
  let rev = 0;
  return {
    blobs, calls, BlobNotFoundError, BlobPreconditionFailedError,
    async put(pathname, body, o = {}) {
      calls.push({ op: 'put', pathname, o });
      const cur = blobs.get(pathname);
      if (cur && !o.allowOverwrite) throw new Error('This blob already exists');
      if (o.ifMatch && (!cur || cur.etag !== o.ifMatch)) throw new BlobPreconditionFailedError('etag');
      const etag = '"v' + (++rev) + '"';
      blobs.set(pathname, { body: String(body), etag });
      return { pathname, etag };
    },
    async get(pathname, o = {}) {
      calls.push({ op: 'get', pathname, o });
      const cur = blobs.get(pathname);
      if (!cur) return null;
      return { statusCode: 200, stream: new Response(cur.body).body, blob: { pathname, etag: cur.etag } };
    },
    async head(pathname) {
      if (!blobs.has(pathname)) throw new BlobNotFoundError(pathname);
      return { pathname, etag: blobs.get(pathname).etag };
    },
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const all = Array.from(blobs.keys()).filter((k) => k.startsWith(prefix)).sort();
      const start = cursor ? Number(cursor) : 0;
      const page = all.slice(start, start + Math.min(limit, 2)); // tiny pages to exercise paging
      const next = start + page.length;
      return { blobs: page.map((pathname) => ({ pathname })), hasMore: next < all.length, cursor: String(next) };
    },
  };
}

function backends() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'dkcp-store-'));
  return [
    ['files', createFileBackend(dir), () => fs.rmSync(dir, { recursive: true, force: true })],
    ['blob', createBlobBackend(fakeBlobSdk()), () => {}],
    ['memory', createMemoryBackend(), () => {}],
  ];
}

test('every storage backend creates, reads, updates and lists orders the same way', async () => {
  for (const [name, storage, cleanup] of backends()) {
    const store = createOrderStore(storage, { prefix: 'DKC', firstNumber: 10001 });
    const a = await store.create({ status: 'PENDING_PAYMENT', totalPaise: 68000 });
    const b = await store.create({ status: 'PENDING_PAYMENT', totalPaise: 15000 });
    assert.equal(a.id, 'DKC10001', name);
    assert.equal(b.id, 'DKC10002', name);
    assert.equal((await store.get('DKC10001')).totalPaise, 68000, name);
    assert.equal(await store.get('DKC99999'), null, name);
    assert.equal(await store.get('../etc/passwd'), null, name);

    const saved = await store.update('DKC10002', (o) => { o.status = 'PAID'; });
    assert.equal(saved.status, 'PAID', name);
    assert.equal((await store.get('DKC10002')).status, 'PAID', name);
    assert.equal(await store.update('DKC55555', () => {}), null, name);

    assert.deepEqual((await store.list()).map((o) => o.id), ['DKC10002', 'DKC10001'], name + ' newest first');
    assert.deepEqual((await store.list({ status: 'PAID' })).map((o) => o.id), ['DKC10002'], name);

    await appendEnquiry(storage, { name: 'First' });
    await new Promise((r) => setTimeout(r, 5));
    await appendEnquiry(storage, { name: 'Second' });
    assert.deepEqual((await readEnquiries(storage)).map((e) => e.name), ['Second', 'First'], name);
    cleanup();
  }
});

test('order numbers are never handed out twice, even when orders arrive together', async () => {
  for (const [name, storage, cleanup] of backends()) {
    // Two app instances sharing one storage, like two Vercel function copies.
    const one = createOrderStore(storage);
    const two = createOrderStore(storage);
    const made = await Promise.all(Array.from({ length: 12 }, (_, i) => (i % 2 ? one : two).create({ n: i })));
    const ids = made.map((o) => o.id);
    assert.equal(new Set(ids).size, 12, name + ': ' + ids.join(','));
    cleanup();
  }
});

test('a change is re-applied when the order was saved by someone else in between', async () => {
  const storage = createMemoryBackend();
  const store = createOrderStore(storage);
  const o = await store.create({ status: 'PENDING_PAYMENT', attempts: [] });
  let sneak = true;
  const realRead = storage.read;
  storage.read = async (key) => {
    const doc = await realRead(key);
    if (sneak) { // another request saves the order right after we read it
      sneak = false;
      const other = JSON.parse(doc.text);
      other.tracking = 'AWB123';
      await storage.write(key, JSON.stringify(other), doc.etag);
    }
    return doc;
  };
  const saved = await store.update(o.id, (x) => { x.status = 'PAID'; });
  assert.equal(saved.status, 'PAID');
  assert.equal(saved.tracking, 'AWB123', 'the other change was kept');
  await assert.rejects(storage.write('orders/' + o.id + '.json', '{}', 'stale-etag'), ConflictError);
});

test('blob storage is private, always reads the latest copy and guards overwrites', async () => {
  const sdk = fakeBlobSdk();
  const store = createOrderStore(createBlobBackend(sdk));
  const o = await store.create({ status: 'PENDING_PAYMENT' });
  await store.update(o.id, (x) => { x.status = 'CANCELLED'; });
  const puts = sdk.calls.filter((c) => c.op === 'put');
  const gets = sdk.calls.filter((c) => c.op === 'get');
  assert.ok(puts.length >= 2 && gets.length >= 1);
  for (const c of puts) assert.equal(c.o.access, 'private');
  for (const c of gets) assert.deepEqual([c.o.access, c.o.useCache], ['private', false]);
  assert.ok(!puts[0].o.allowOverwrite, 'a new order never overwrites');
  assert.ok(puts[1].o.allowOverwrite && puts[1].o.ifMatch, 'an update only replaces the version it read');
});

test('storage is chosen from the environment', () => {
  assert.equal(createStorage({}, os.tmpdir()).kind, 'files');
  assert.equal(createStorage({ VERCEL: '1' }, os.tmpdir()).kind, 'none');
  assert.equal(createStorage({ VERCEL: '1', BLOB_STORE_ID: 'store_x' }, os.tmpdir()).kind, 'blob');
});

test('on Vercel without storage the pages work and checkout is switched off', async () => {
  const quiet = { warn() {}, error() {}, log() {} };
  const app = createApp({ env: { VERCEL: '1', VERCEL_PROJECT_PRODUCTION_URL: 'shop.example.test', TRUST_PROXY: '0' }, log: quiet });
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    for (const p of ['/', '/shop', '/checkout', '/hi/shop']) assert.equal((await fetch(base + p)).status, 200, p);
    const health = await (await fetch(base + '/healthz')).json();
    assert.equal(health.storage, 'none');
    assert.equal(health.upiQr, false);
    const res = await fetch(base + '/api/checkout', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: [{ slug: 'tricho-dkc', qty: 1 }], customer, method: 'UPI_QR' }),
    });
    assert.equal(res.status, 503);
    const robots = await (await fetch(base + '/robots.txt')).text();
    assert.match(robots, /Sitemap: https:\/\/shop\.example\.test\/sitemap\.xml/);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('the daily recheck route needs the cron secret', async () => {
  const quiet = { warn() {}, error() {}, log() {} };
  const mk = async (env) => {
    const app = createApp({ env: Object.assign({ TRUST_PROXY: '0' }, env), storage: createMemoryBackend(), log: quiet });
    const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
    return { server, url: 'http://127.0.0.1:' + server.address().port + '/api/cron/reconcile' };
  };
  const a = await mk({});
  const b = await mk({ CRON_SECRET: 'cron-test-value' });
  try {
    assert.equal((await fetch(a.url)).status, 503);
    assert.equal((await fetch(b.url)).status, 401);
    assert.equal((await fetch(b.url, { headers: { Authorization: 'Bearer wrong' } })).status, 401);
    const ok = await fetch(b.url, { headers: { Authorization: 'Bearer cron-test-value' } });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { ok: true, checked: 0 });
  } finally {
    await new Promise((resolve) => a.server.close(resolve));
    await new Promise((resolve) => b.server.close(resolve));
  }
});
