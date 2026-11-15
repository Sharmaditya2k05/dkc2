'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

// Where orders and enquiries are kept. Every backend stores small JSON
// documents under keys like "orders/DKC10001.json" and offers the same four
// operations, so the rest of the site does not care which one is in use:
//
//   putNew(key, text)        -> true, or false when the key already exists
//   read(key)                -> { text, etag } or null
//   write(key, text, etag)   -> replaces an existing document; throws a
//                               ConflictError when it changed since `etag`
//   keys(prefix)             -> all keys that start with prefix
//
//   files  : a folder on disk (normal Node hosting, VPS, cPanel)
//   blob   : a private Vercel Blob store (Vercel has no writable disk)
//   memory : tests
//   none   : nothing configured; reads are empty and writes fail clearly

class ConflictError extends Error {
  constructor(key) { super('Document changed while it was being updated: ' + key); this.code = 'CONFLICT'; }
}
class StorageUnavailableError extends Error {
  constructor() { super('Order storage is not configured'); this.code = 'STORAGE_UNAVAILABLE'; }
}

const KEY_RE = /^[a-z]+\/[A-Za-z0-9._-]+\.json$/;
function checkKey(key) {
  if (!KEY_RE.test(key)) throw new Error('Bad storage key: ' + key);
  return key;
}

// ---------------------------------------------------------------- files
function createFileBackend(dataDir) {
  const fileOf = (key) => path.join(dataDir, ...checkKey(key).split('/'));
  return {
    kind: 'files',
    available: true,
    async putNew(key, text) {
      const f = fileOf(key);
      fs.mkdirSync(path.dirname(f), { recursive: true });
      try {
        fs.writeFileSync(f, text, { flag: 'wx' }); // exclusive create
        return true;
      } catch (e) {
        if (e.code === 'EEXIST') return false;
        throw e;
      }
    },
    async read(key) {
      try {
        return { text: fs.readFileSync(fileOf(key), 'utf8'), etag: null };
      } catch (e) {
        if (e.code === 'ENOENT') return null;
        throw e;
      }
    },
    async write(key, text) {
      const f = fileOf(key);
      const tmp = f + '.' + process.pid + '.' + crypto.randomBytes(4).toString('hex') + '.tmp';
      fs.writeFileSync(tmp, text);
      fs.renameSync(tmp, f); // atomic replace
    },
    async keys(prefix) {
      const dir = path.join(dataDir, prefix.replace(/\/$/, ''));
      let names;
      try { names = fs.readdirSync(dir); } catch (e) { if (e.code === 'ENOENT') return []; throw e; }
      return names.filter((n) => n.endsWith('.json')).map((n) => prefix + n);
    },
  };
}

// ----------------------------------------------------------------- blob
// sdk is @vercel/blob (or a stand-in in tests). The store must be a PRIVATE
// Blob store connected to the Vercel project: it holds customer names,
// phone numbers and addresses.
function createBlobBackend(sdk) {
  const opts = { access: 'private', contentType: 'application/json', cacheControlMaxAge: 60 };
  async function exists(key) {
    try { await sdk.head(key); return true; } catch (e) {
      if (e instanceof sdk.BlobNotFoundError) return false;
      throw e;
    }
  }
  return {
    kind: 'blob',
    available: true,
    async putNew(key, text) {
      checkKey(key);
      try {
        await sdk.put(key, text, opts); // fails when the pathname is taken
        return true;
      } catch (e) {
        if (await exists(key).catch(() => false)) return false;
        throw e;
      }
    },
    async read(key) {
      checkKey(key);
      // useCache:false always returns the latest saved version.
      const r = await sdk.get(key, { access: 'private', useCache: false });
      if (!r || r.statusCode !== 200 || !r.stream) return null;
      return { text: await new Response(r.stream).text(), etag: (r.blob && r.blob.etag) || null };
    },
    async write(key, text, etag) {
      checkKey(key);
      try {
        await sdk.put(key, text, Object.assign({ allowOverwrite: true }, etag ? { ifMatch: etag } : {}, opts));
      } catch (e) {
        if (e instanceof sdk.BlobPreconditionFailedError) throw new ConflictError(key);
        throw e;
      }
    },
    async keys(prefix) {
      const out = [];
      let cursor;
      for (let page = 0; page < 50; page++) {
        const r = await sdk.list({ prefix, cursor, limit: 1000 });
        for (const b of r.blobs) if (KEY_RE.test(b.pathname)) out.push(b.pathname);
        if (!r.hasMore) break;
        cursor = r.cursor;
      }
      return out;
    },
  };
}

// --------------------------------------------------------------- memory
function createMemoryBackend() {
  const docs = new Map();
  let rev = 0;
  return {
    kind: 'memory',
    available: true,
    docs,
    async putNew(key, text) {
      checkKey(key);
      if (docs.has(key)) return false;
      docs.set(key, { text, etag: 'e' + (++rev) });
      return true;
    },
    async read(key) {
      const d = docs.get(checkKey(key));
      return d ? { text: d.text, etag: d.etag } : null;
    },
    async write(key, text, etag) {
      const d = docs.get(checkKey(key));
      if (d && etag && d.etag !== etag) throw new ConflictError(key);
      docs.set(key, { text, etag: 'e' + (++rev) });
    },
    async keys(prefix) {
      return Array.from(docs.keys()).filter((k) => k.startsWith(prefix));
    },
  };
}

// ----------------------------------------------------------------- none
function createUnavailableBackend() {
  const fail = async () => { throw new StorageUnavailableError(); };
  return { kind: 'none', available: false, putNew: fail, write: fail, read: async () => null, keys: async () => [] };
}

// Picks the backend from the environment.
function createStorage(env, dataDir) {
  if (env.BLOB_STORE_ID || env.BLOB_READ_WRITE_TOKEN) return createBlobBackend(require('@vercel/blob'));
  // Vercel functions cannot write to disk, so never fall back to files there.
  if (env.VERCEL) return createUnavailableBackend();
  return createFileBackend(dataDir);
}

module.exports = {
  createStorage, createFileBackend, createBlobBackend, createMemoryBackend, createUnavailableBackend,
  ConflictError, StorageUnavailableError,
};
