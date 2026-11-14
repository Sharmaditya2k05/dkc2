'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { createPhonePe, HOSTS } = require('../src/phonepe');
const { fakePhonePe } = require('./helpers');

const env = { PHONEPE_ENV: 'sandbox', PHONEPE_CLIENT_ID: 'cid', PHONEPE_CLIENT_SECRET: 's3cret', PHONEPE_CLIENT_VERSION: '1' };

test('uses the documented sandbox and production endpoints', () => {
  const sandbox = createPhonePe(env, async () => ({}));
  assert.equal(sandbox.hosts.token, 'https://api-preprod.phonepe.com/apis/pg-sandbox/v1/oauth/token');
  assert.equal(sandbox.hosts.pay, 'https://api-preprod.phonepe.com/apis/pg-sandbox/checkout/v2/pay');
  const prod = createPhonePe(Object.assign({}, env, { PHONEPE_ENV: 'production', PHONEPE_BASE_URL: 'http://localhost:4100' }), async () => ({}));
  assert.equal(prod.hosts.token, 'https://api.phonepe.com/apis/identity-manager/v1/oauth/token');
  assert.equal(prod.hosts.pay, HOSTS.production.pay, 'the local override is ignored in production');
  assert.equal(prod.checkoutJs, 'https://mercury.phonepe.com/web/bundle/checkout.js');
});

test('token is requested once, sent as O-Bearer, and refreshed after a 401', async () => {
  const pp = fakePhonePe();
  const client = createPhonePe(env, pp.fetchImpl);
  await client.createPayment({ merchantOrderId: 'DKC10001-1', amountPaise: 68000, redirectUrl: 'https://x.test/order/DKC10001?k=a', udf1: 'DKC10001' });
  await client.orderStatus('DKC10001-1');
  assert.equal(pp.state.tokens, 1, 'token reused');
  const tokenCall = pp.state.calls[0];
  assert.equal(tokenCall.headers['Content-Type'], 'application/x-www-form-urlencoded');
  assert.equal(new URLSearchParams(tokenCall.body).get('grant_type'), 'client_credentials');
  assert.equal(new URLSearchParams(tokenCall.body).get('client_secret'), 's3cret');
  assert.equal(pp.state.calls[1].headers.Authorization, 'O-Bearer tok1');

  pp.state.expireTokenOnce = true;
  const st = await client.orderStatus('DKC10001-1');
  assert.equal(st.state, 'PENDING');
  assert.equal(pp.state.tokens, 2, 'token refreshed after 401');
});

test('status maps the payment details and rejects bad ids', async () => {
  const pp = fakePhonePe();
  const client = createPhonePe(env, pp.fetchImpl);
  await client.createPayment({ merchantOrderId: 'DKC10002-1', amountPaise: 15000, redirectUrl: 'https://x.test/o' });
  pp.state.orders.get('DKC10002-1').state = 'COMPLETED';
  const st = await client.orderStatus('DKC10002-1');
  assert.deepEqual({ state: st.state, amountPaise: st.amountPaise, transactionId: st.transactionId, paymentMode: st.paymentMode, utr: st.utr },
    { state: 'COMPLETED', amountPaise: 15000, transactionId: 'OM123', paymentMode: 'UPI_INTENT', utr: '412345678901' });
  await assert.rejects(() => client.orderStatus('../../etc'), /Invalid merchantOrderId/);
  await assert.rejects(() => client.orderStatus('UNKNOWN-1'), /No entry found/);
  await assert.rejects(() => client.createPayment({ merchantOrderId: 'A-1', amountPaise: 50, redirectUrl: 'https://x.test' }), /Invalid amount/);
});

test('webhook authorisation is SHA256(username:password)', () => {
  const none = createPhonePe(env, async () => ({}));
  assert.equal(none.webhookAuthorised('anything'), false, 'no credentials configured: reject everything');
  const client = createPhonePe(Object.assign({}, env, { PHONEPE_WEBHOOK_USERNAME: 'u', PHONEPE_WEBHOOK_PASSWORD: 'p' }), async () => ({}));
  const good = crypto.createHash('sha256').update('u:p').digest('hex');
  assert.equal(client.webhookAuthorised(good), true);
  assert.equal(client.webhookAuthorised(good.toUpperCase()), true);
  assert.equal(client.webhookAuthorised('SHA256 ' + good), true);
  assert.equal(client.webhookAuthorised(good.slice(0, -1) + '0'), good.endsWith('0'));
  assert.equal(client.webhookAuthorised(''), false);
  assert.equal(client.webhookAuthorised(undefined), false);
});
