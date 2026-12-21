'use strict';
const crypto = require('crypto');

// Paytm Payment Gateway: Initiate Transaction, Paytm's hosted payment page, and
// Transaction Status v3.
// Docs: https://www.paytmpayments.com/docs/api/initiate-transaction-api
//       https://www.paytmpayments.com/docs/api/v3/transaction-status-api
//
// The merchant key stays on the server. The browser only ever receives the
// merchant ID and a short-lived token for one payment.

const HOSTS = {
  staging: 'https://securestage.paytmpayments.com',
  production: 'https://secure.paytmpayments.com',
};
const IV = '@@@@&&&&####$$$$'; // fixed by Paytm's checksum format
const ID_RE = /^[A-Za-z0-9_-]{1,50}$/;

class PaytmError extends Error {
  constructor(message, details) {
    super(message);
    this.name = 'PaytmError';
    this.details = details;
  }
}

// Paytm's checksum: AES-128-CBC of sha256(text|salt) followed by the 4-character salt.
function sign(text, key, salt = crypto.randomBytes(3).toString('base64')) {
  const cipher = crypto.createCipheriv('aes-128-cbc', key, IV);
  return cipher.update(digest(text, salt), 'utf8', 'base64') + cipher.final('base64');
}

function verify(text, key, checksum) {
  let plain;
  try {
    const decipher = crypto.createDecipheriv('aes-128-cbc', key, IV);
    plain = decipher.update(String(checksum || ''), 'base64', 'utf8') + decipher.final('utf8');
  } catch (e) {
    return false;
  }
  const expected = Buffer.from(digest(text, plain.slice(-4)));
  const got = Buffer.from(plain);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

function digest(text, salt) {
  return crypto.createHash('sha256').update(text + '|' + salt, 'utf8').digest('hex') + salt;
}

// Form posts are signed over their values, ordered by field name.
function formText(params) {
  return Object.keys(params).sort().map((k) => params[k]).join('|');
}

function createPaytm(env, fetchImpl) {
  const doFetch = fetchImpl || globalThis.fetch;
  const production = String(env.PAYTM_ENV || 'staging').toLowerCase() === 'production';
  let host = production ? HOSTS.production : HOSTS.staging;
  // Local development only: point at tools/fake-paytm.js. Ignored in production.
  if (!production && env.PAYTM_BASE_URL) host = String(env.PAYTM_BASE_URL).replace(/\/+$/, '');
  const mid = (env.PAYTM_MID || '').trim();
  const key = (env.PAYTM_MERCHANT_KEY || '').trim();
  const website = (env.PAYTM_WEBSITE || '').trim() || (production ? 'DEFAULT' : 'WEBSTAGING');
  const configured = Boolean(mid && key);

  async function call(path, body) {
    if (!configured) throw new PaytmError('Paytm is not configured');
    if (Buffer.byteLength(key) !== 16) {
      throw new PaytmError('PAYTM_MERCHANT_KEY must be 16 characters. If the key contains #, put it in double quotes in .env');
    }
    const text = JSON.stringify(body); // must be sent exactly as signed
    const res = await doFetch(host + path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: '{"head":{"signature":' + JSON.stringify(sign(text, key)) + '},"body":' + text + '}',
      signal: AbortSignal.timeout(15000),
    });
    let json = null;
    try { json = await res.json(); } catch (e) { /* handled below */ }
    const out = json && json.body;
    if (!res.ok || !out || !out.resultInfo) throw new PaytmError('Paytm gave no usable answer', { status: res.status });
    return out;
  }

  // Starts one payment attempt. Returns the form that opens Paytm's payment page.
  async function createPayment({ merchantOrderId, amountPaise, returnUrl, customerRef, mobile }) {
    if (!ID_RE.test(merchantOrderId)) throw new PaytmError('Invalid merchantOrderId');
    if (!Number.isInteger(amountPaise) || amountPaise < 100) throw new PaytmError('Invalid amount');
    const query = '?mid=' + encodeURIComponent(mid) + '&orderId=' + encodeURIComponent(merchantOrderId);
    const out = await call('/theia/api/v1/initiateTransaction' + query, {
      requestType: 'Payment', mid, websiteName: website, orderId: merchantOrderId, callbackUrl: returnUrl,
      txnAmount: { value: (amountPaise / 100).toFixed(2), currency: 'INR' },
      userInfo: Object.assign({ custId: String(customerRef || merchantOrderId) }, mobile ? { mobile } : {}),
    });
    if (out.resultInfo.resultStatus !== 'S' || !out.txnToken) {
      throw new PaytmError('Paytm could not create the payment: ' + out.resultInfo.resultMsg, { resultInfo: out.resultInfo });
    }
    return {
      payForm: { action: host + '/theia/api/v1/showPaymentPage' + query, fields: { mid, orderId: merchantOrderId, txnToken: out.txnToken } },
    };
  }

  // The only source of truth for whether an order was paid.
  async function orderStatus(merchantOrderId) {
    if (!ID_RE.test(merchantOrderId)) throw new PaytmError('Invalid merchantOrderId');
    const out = await call('/v3/order/status', { mid, orderId: merchantOrderId });
    const info = out.resultInfo;
    // The customer has not paid (yet): Paytm only records an order once a payment is tried.
    if (info.resultStatus === 'NO_RECORD_FOUND') return { state: 'PENDING' };
    // Paytm also answers TXN_FAILURE for its own errors (501, bad checksum, wrong
    // merchant). Those carry no order, and must not be read as a failed payment.
    const state = { TXN_SUCCESS: 'COMPLETED', TXN_FAILURE: 'FAILED', PENDING: 'PENDING' }[info.resultStatus];
    if (!state || out.orderId !== merchantOrderId || (out.mid && out.mid !== mid) || String(info.resultCode) === '501') {
      throw new PaytmError('Paytm status check failed: ' + info.resultCode + ' ' + info.resultMsg);
    }
    return {
      state,
      amountPaise: Math.round(Number(out.txnAmount) * 100),
      transactionId: out.txnId || null,
      paymentMode: out.paymentMode || null,
      utr: out.bankTxnId || null,
      errorCode: state === 'FAILED' ? String(info.resultCode) : null,
    };
  }

  // Callbacks and webhooks are form posts signed with CHECKSUMHASH. Even a valid one
  // is only a hint: the caller re-checks the order with orderStatus().
  function webhookAuthorised(body) {
    if (!configured || !body || body.MID !== mid) return false;
    const { CHECKSUMHASH: checksum, ...params } = body;
    if (typeof checksum !== 'string' || Object.values(params).some((v) => typeof v !== 'string')) return false;
    return verify(formText(params), key, checksum);
  }

  return {
    id: 'PAYTM', label: 'Paytm', configured, production, host, origin: new URL(host).origin,
    createPayment, orderStatus, webhookAuthorised,
  };
}

module.exports = { createPaytm, PaytmError, HOSTS, sign, verify, formText };
