'use strict';
const crypto = require('crypto');

// PhonePe Payment Gateway, Standard Checkout v2.
// Docs: https://developer.phonepe.com/payment-gateway/website-integration/standard-checkout/api-integration/api-reference/
//
// The client secret stays on the server. The browser only ever receives the
// short-lived PayPage URL that PhonePe returns for one order.

const HOSTS = {
  sandbox: {
    token: 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token',
    pay: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay',
    status: 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/order/',
    checkoutJs: 'https://mercury-stg.phonepe.com/web/bundle/checkout.js',
  },
  production: {
    token: 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token',
    pay: 'https://api.phonepe.com/apis/pg/checkout/v2/pay',
    status: 'https://api.phonepe.com/apis/pg/checkout/v2/order/',
    checkoutJs: 'https://mercury.phonepe.com/web/bundle/checkout.js',
  },
};

class PhonePeError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'PhonePeError';
    this.details = details;
  }
}

function createPhonePe(env, fetchImpl) {
  const doFetch = fetchImpl || globalThis.fetch;
  const production = String(env.PHONEPE_ENV || 'sandbox').toLowerCase() === 'production';
  let hosts = production ? HOSTS.production : HOSTS.sandbox;
  // Local development only: point at tools/fake-phonepe.js. Ignored in production.
  if (!production && env.PHONEPE_BASE_URL) {
    const base = String(env.PHONEPE_BASE_URL).replace(/\/+$/, '');
    hosts = {
      token: base + '/v1/oauth/token',
      pay: base + '/checkout/v2/pay',
      status: base + '/checkout/v2/order/',
      checkoutJs: env.PHONEPE_CHECKOUT_JS || base + '/web/bundle/checkout.js',
    };
  }
  const clientId = (env.PHONEPE_CLIENT_ID || '').trim();
  const clientSecret = (env.PHONEPE_CLIENT_SECRET || '').trim();
  const clientVersion = String(env.PHONEPE_CLIENT_VERSION || '1').trim();
  const configured = Boolean(clientId && clientSecret);

  let cached = null; // { token, expiresAt (ms) }

  async function getToken(force) {
    if (!configured) throw new PhonePeError('PhonePe is not configured');
    if (!force && cached && cached.expiresAt - Date.now() > 60 * 1000) return cached.token;
    const body = new URLSearchParams({
      client_id: clientId,
      client_version: clientVersion,
      client_secret: clientSecret,
      grant_type: 'client_credentials',
    });
    const res = await doFetch(hosts.token, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    });
    const json = await readJson(res);
    if (!res.ok || !json || !json.access_token) {
      throw new PhonePeError('PhonePe authorisation failed', { status: res.status, body: redact(json) });
    }
    const expiresAt = json.expires_at ? Number(json.expires_at) * 1000 : Date.now() + 10 * 60 * 1000;
    cached = { token: json.access_token, expiresAt };
    return cached.token;
  }

  async function call(url, init) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const token = await getToken(attempt === 1);
      const res = await doFetch(url, Object.assign({}, init, {
        headers: Object.assign({ 'Content-Type': 'application/json', Authorization: 'O-Bearer ' + token }, init.headers || {}),
      }));
      const json = await readJson(res);
      if (res.status === 401 && attempt === 0) continue; // token expired early: refresh once
      return { res, json };
    }
    throw new PhonePeError('PhonePe request failed');
  }

  // Creates a payment for one attempt. Returns the PayPage URL to open.
  async function createPayment({ merchantOrderId, amountPaise, redirectUrl, udf1, udf2, expireAfter = 1200 }) {
    if (!/^[A-Za-z0-9_-]{1,63}$/.test(merchantOrderId)) throw new PhonePeError('Invalid merchantOrderId');
    if (!Number.isInteger(amountPaise) || amountPaise < 100) throw new PhonePeError('Invalid amount');
    const body = {
      merchantOrderId,
      amount: amountPaise,
      expireAfter,
      metaInfo: { udf1: String(udf1 || '').slice(0, 256), udf2: String(udf2 || '').slice(0, 256) },
      paymentFlow: {
        type: 'PG_CHECKOUT',
        message: 'Payment for order ' + (udf1 || merchantOrderId),
        merchantUrls: { redirectUrl },
      },
    };
    const { res, json } = await call(hosts.pay, { method: 'POST', body: JSON.stringify(body) });
    if (!res.ok || !json || !json.redirectUrl) {
      throw new PhonePeError((json && json.message) || 'PhonePe could not create the payment', { status: res.status, body: json });
    }
    return { phonepeOrderId: json.orderId, state: json.state, expireAt: json.expireAt, payPageUrl: json.redirectUrl };
  }

  // The only source of truth for whether an order was paid.
  async function orderStatus(merchantOrderId) {
    if (!/^[A-Za-z0-9_-]{1,63}$/.test(merchantOrderId)) throw new PhonePeError('Invalid merchantOrderId');
    const url = hosts.status + encodeURIComponent(merchantOrderId) + '/status?details=false';
    const { res, json } = await call(url, { method: 'GET' });
    if (!res.ok || !json || !json.state) {
      throw new PhonePeError((json && json.message) || 'PhonePe status check failed', { status: res.status, body: json });
    }
    const last = Array.isArray(json.paymentDetails) && json.paymentDetails.length ? json.paymentDetails[json.paymentDetails.length - 1] : null;
    return {
      state: json.state, // PENDING | COMPLETED | FAILED
      amountPaise: Number(json.amount),
      phonepeOrderId: json.orderId || null,
      transactionId: last ? last.transactionId || null : null,
      paymentMode: last ? last.paymentMode || null : null,
      utr: last && last.rail ? last.rail.utr || last.rail.upiTransactionId || null : null,
      errorCode: json.errorCode || (last && last.errorCode) || null,
    };
  }

  // Webhooks created with "username + password" send Authorization: SHA256(username:password).
  // The webhook body is never trusted on its own: the caller re-checks the order with orderStatus().
  function webhookAuthorised(headerValue) {
    const user = env.PHONEPE_WEBHOOK_USERNAME || '';
    const pass = env.PHONEPE_WEBHOOK_PASSWORD || '';
    if (!user || !pass) return false;
    const expected = crypto.createHash('sha256').update(user + ':' + pass).digest('hex');
    const got = String(headerValue || '').trim().replace(/^sha256[ =:]/i, '').toLowerCase();
    if (got.length !== expected.length) return false;
    return crypto.timingSafeEqual(Buffer.from(got), Buffer.from(expected));
  }

  return {
    id: 'PHONEPE', label: 'PhonePe', configured, production, checkoutJs: hosts.checkoutJs, hosts,
    webhookConfigured: Boolean(env.PHONEPE_WEBHOOK_USERNAME && env.PHONEPE_WEBHOOK_PASSWORD),
    getToken, createPayment, orderStatus, webhookAuthorised,
  };
}

async function readJson(res) {
  try {
    return await res.json();
  } catch (e) {
    return null;
  }
}

function redact(json) {
  if (!json || typeof json !== 'object') return json;
  const out = Object.assign({}, json);
  for (const k of ['access_token', 'encrypted_access_token']) if (out[k]) out[k] = '[hidden]';
  return out;
}

module.exports = { createPhonePe, PhonePeError, HOSTS };
