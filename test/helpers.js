'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');

// A scripted PhonePe: records calls and answers like the real API.
function fakePhonePe() {
  const state = { calls: [], orders: new Map(), tokens: 0, failPay: false, expireTokenOnce: false };
  async function fetchImpl(url, init = {}) {
    const u = String(url);
    state.calls.push({ url: u, method: init.method || 'GET', headers: init.headers || {}, body: init.body });
    const json = (status, body) => ({ ok: status >= 200 && status < 300, status, json: async () => body });
    if (u.endsWith('/v1/oauth/token')) {
      state.tokens++;
      return json(200, { access_token: 'tok' + state.tokens, token_type: 'O-Bearer', expires_at: Math.floor(Date.now() / 1000) + 3600 });
    }
    if (state.expireTokenOnce) {
      state.expireTokenOnce = false;
      return json(401, { code: 'UNAUTHORIZED' });
    }
    if (u.endsWith('/checkout/v2/pay')) {
      if (state.failPay) return json(500, { code: 'INTERNAL_SERVER_ERROR', message: 'boom' });
      const body = JSON.parse(init.body);
      state.orders.set(body.merchantOrderId, { amount: body.amount, state: 'PENDING', body });
      return json(200, { orderId: 'OMO1', state: 'PENDING', expireAt: Date.now() + 1200000, redirectUrl: 'https://mercury-uat.phonepe.com/transact/x?token=' + body.merchantOrderId });
    }
    const m = /\/checkout\/v2\/order\/([^/]+)\/status/.exec(u);
    if (m) {
      const o = state.orders.get(decodeURIComponent(m[1]));
      if (!o) return json(400, { code: 'INVALID_MERCHANT_ORDER_ID', message: 'No entry found' });
      return json(200, {
        orderId: 'OMO1', state: o.state, amount: o.reportAmount != null ? o.reportAmount : o.amount,
        paymentDetails: o.state === 'PENDING' ? [] : [{ transactionId: 'OM123', paymentMode: 'UPI_INTENT', amount: o.amount, state: o.state, rail: { type: 'UPI', utr: '412345678901' } }],
      });
    }
    return json(404, { code: 'NOT_FOUND' });
  }
  return { state, fetchImpl };
}

async function startSite(envOverrides = {}, options = {}) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dkcp-test-'));
  const pp = fakePhonePe();
  const env = Object.assign({
    SITE_URL: 'https://shop.example.test', PHONEPE_ENV: 'sandbox', PHONEPE_CLIENT_ID: 'cid', PHONEPE_CLIENT_SECRET: 'secret',
    PHONEPE_CLIENT_VERSION: '1', PHONEPE_WEBHOOK_USERNAME: 'hookuser', PHONEPE_WEBHOOK_PASSWORD: 'hookpass',
    ADMIN_USER: 'admin', ADMIN_PASSWORD: 'correct horse battery', TRUST_PROXY: '0',
  }, envOverrides);
  const quiet = { warn() {}, error() {}, log() {} };
  const app = createApp(Object.assign({ env, dataDir, fetchImpl: pp.fetchImpl, log: quiet }, options));
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = 'http://127.0.0.1:' + server.address().port;
  const services = app.locals.services;
  return {
    base, pp: pp.state, services, env, dataDir,
    get: (p, opts) => fetch(base + p, Object.assign({ redirect: 'manual' }, opts)),
    post: (p, body, headers) => fetch(base + p, {
      method: 'POST', redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/json' }, headers || {}), body: JSON.stringify(body),
    }),
    form: (p, fields, headers) => fetch(base + p, {
      method: 'POST', redirect: 'manual', headers: Object.assign({ 'Content-Type': 'application/x-www-form-urlencoded' }, headers || {}),
      body: new URLSearchParams(fields).toString(),
    }),
    close: () => new Promise((resolve) => server.close(() => { fs.rmSync(dataDir, { recursive: true, force: true }); resolve(); })),
  };
}

const customer = {
  name: 'Ramesh Kumar', mobile: '9812345678', email: '', address1: 'Village Rampur, near primary school', address2: '',
  city: 'Aligarh', state: 'Uttar Pradesh', pincode: '202001', notes: '',
};

module.exports = { startSite, fakePhonePe, customer };
