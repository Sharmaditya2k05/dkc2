'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { startSite, customer } = require('./helpers');
const { createPaytm, HOSTS, sign, verify, formText } = require('../src/paytm');

const KEY = 'abcd#1234&EFGH%9';
const ENV = { PAYTM_MID: 'M1', PAYTM_MERCHANT_KEY: KEY };
const ITEMS = [{ slug: 'tricho-dkc', qty: 1 }];

// A scripted Paytm that rejects wrongly signed requests, as the real one does.
function fakePaytm() {
  const state = { calls: [], orders: new Map(), broken: false };
  async function fetchImpl(url, init) {
    const msg = JSON.parse(init.body);
    state.calls.push({ url: String(url), body: msg.body });
    const reply = (status, code, more) => ({ ok: true, status: 200, json: async () => ({ head: {}, body: Object.assign({ resultInfo: { resultStatus: status, resultCode: code, resultMsg: 'msg' } }, more) }) });
    const signedText = init.body.slice(init.body.indexOf('"body":') + 7, -1);
    if (!verify(signedText, KEY, msg.head.signature)) return reply('F', '2005');
    const id = msg.body.orderId;
    if (String(url).includes('/initiateTransaction')) {
      state.orders.set(id, { value: msg.body.txnAmount.value });
      return reply('S', '0000', { txnToken: 'tok-' + id });
    }
    // Seen on the real API: its own errors also say TXN_FAILURE, without an order.
    if (state.broken) return reply('TXN_FAILURE', '501');
    const o = state.orders.get(id);
    if (!o || !o.status) return reply('NO_RECORD_FOUND', '331');
    return reply(o.status, o.status === 'TXN_SUCCESS' ? '01' : '227', { mid: 'M1', orderId: id, txnId: 'T1', txnAmount: o.value, paymentMode: 'UPI', bankTxnId: '4123' });
  }
  return { state, fetchImpl };
}

async function withSite(fn, env) {
  const pt = fakePaytm();
  const site = await startSite(Object.assign({}, ENV, env), { fetchImpl: pt.fetchImpl });
  try { await fn(site, pt.state); } finally { await site.close(); }
}

async function placeOrder(site) {
  const res = await site.post('/api/checkout', { items: ITEMS, customer, method: 'PAYTM' });
  assert.equal(res.status, 200);
  const json = await res.json();
  return Object.assign(json, { k: new URL(json.statusUrl, site.base).searchParams.get('k') });
}

const notice = (fields) => {
  const body = Object.assign({ MID: 'M1', BANKNAME: '' }, fields);
  return Object.assign(body, { CHECKSUMHASH: sign(formText(body), KEY) });
};

test('checksums match the ones made by the official paytmchecksum package', () => {
  const json = '{"mid":"M1","note":"किसान"}';
  const form = formText({ ORDERID: 'DKC10001-1', MID: 'M1', STATUS: 'TXN_SUCCESS', BANKNAME: '' });
  assert.equal(sign(form, KEY, 'zZ9/'), 'MU/iXSeNQrnPBmIpHUdNqVdmcwdl2F8kd/bv2ai43lVvvzAKxY9nYU53AqyPoc+ABMotvLD9omqACWcTRqSyFnz7LCl7Z0Wd65pk6tB2o/I=');
  assert.equal(verify(form, KEY, 'MU/iXSeNQrnPBmIpHUdNqVdmcwdl2F8kd/bv2ai43lVvvzAKxY9nYU53AqyPoc+ABMotvLD9omqACWcTRqSyFnz7LCl7Z0Wd65pk6tB2o/I='), true);
  assert.equal(sign(json, KEY, 'Ab1+'), 'ZrTeP6Rygc4KuwfSp+B9XeVilMGK8AWyymf9s1lzR59FFd98DXvM48l4DtzXmrRAXu0I/Yh5jBNEIep5a8/IefMJOSCKNChhUt6ewD5B8Xs=');
  assert.equal(verify(json, KEY, sign(json, KEY)), true);
  assert.equal(verify(json + ' ', KEY, sign(json, KEY)), false);
  for (const bad of ['', undefined, 'nonsense', 'MU/iXSeNQrnPBmIpHUdNqVdmcwdl2F8kd/bv2ai43lVvvzAKxY9nYU53AqyPoc+ABMotvLD9omqACWcTRqSyFnz7LCl7Z0Wd65pk6tB2o/I='.slice(4)]) assert.equal(verify(form, KEY, bad), false);
});

test('staging and production use the right host, and the local override is ignored in production', () => {
  assert.equal(createPaytm(ENV).host, HOSTS.staging);
  assert.equal(createPaytm(Object.assign({ PAYTM_ENV: 'production', PAYTM_BASE_URL: 'http://localhost:4300' }, ENV)).host, HOSTS.production);
});

test('a merchant key cut short is reported clearly', async () => {
  const c = createPaytm({ PAYTM_MID: 'M1', PAYTM_MERCHANT_KEY: 'abcd' }, async () => assert.fail('must not call Paytm'));
  await assert.rejects(() => c.orderStatus('DKC10001-1'), /16 characters/);
});

test('checkout opens Paytm with the catalogue price and never exposes the key', () => withSite(async (site, pt) => {
  const page = await site.get('/checkout');
  const html = await page.text();
  assert.match(html, /value="PAYTM"/);
  assert.match(html, /Pay securely with Paytm/);
  assert.doesNotMatch(html, /\{gateway\}/);
  const csp = page.headers.get('content-security-policy');
  assert.match(csp, /form-action 'self' https:\/\/securestage\.paytmpayments\.com;/);
  assert.match(csp, /script-src 'self';/);

  const o = await placeOrder(site);
  assert.equal(new URL(o.payForm.action).origin, HOSTS.staging);
  assert.deepEqual(o.payForm.fields, { mid: 'M1', orderId: o.orderId + '-1', txnToken: 'tok-' + o.orderId + '-1' });
  assert.ok(!JSON.stringify(o).includes(KEY));
  const order = await site.services.store.get(o.orderId);
  const sent = pt.calls[0].body;
  assert.equal(sent.txnAmount.value, (order.totalPaise / 100).toFixed(2));
  assert.equal(sent.websiteName, 'WEBSTAGING');
  assert.equal(sent.callbackUrl, 'https://shop.example.test/order/' + o.orderId + '/paytm-return?k=' + o.k);
}));

test('coming back from Paytm marks the order paid only when the status API agrees', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  const moid = o.orderId + '-1';
  const back = '/order/' + o.orderId + '/paytm-return?k=' + o.k;
  const headers = { Origin: 'https://securestage.paytmpayments.com' };

  await site.form(back, { ORDERID: moid, STATUS: 'TXN_SUCCESS' }, headers); // forged
  assert.equal((await site.services.store.get(o.orderId)).status, 'PENDING_PAYMENT');
  assert.equal((await site.form('/order/' + o.orderId + '/paytm-return?k=wrong', { ORDERID: moid }, headers)).status, 404);

  pt.orders.get(moid).status = 'TXN_SUCCESS';
  const res = await site.form(back, { ORDERID: moid, STATUS: 'TXN_SUCCESS' }, headers);
  assert.equal(res.status, 303);
  assert.equal(res.headers.get('location'), '/order/' + o.orderId + '?k=' + o.k);
  const order = await site.services.store.get(o.orderId);
  assert.equal(order.status, 'PAID');
  assert.equal(order.paid.method, 'PAYTM');
  assert.equal(order.paid.transactionId, 'T1');
  assert.match(await (await site.get(o.statusUrl)).text(), /Paytm transaction ID/);
}));

test('a wrong amount is flagged, not accepted', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  Object.assign(pt.orders.get(o.orderId + '-1'), { status: 'TXN_SUCCESS', value: '1.00' });
  await site.services.payments.refreshOrder(o.orderId);
  const order = await site.services.store.get(o.orderId);
  assert.equal(order.status, 'PENDING_PAYMENT');
  assert.equal(order.flag, 'AMOUNT_MISMATCH');
}));

test('a Paytm system error is not read as a failed payment', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  pt.broken = true;
  await site.services.payments.refreshOrder(o.orderId);
  assert.equal((await site.services.store.get(o.orderId)).attempts[0].state, 'PENDING');
}));

test('cancelling shows the pay options, and a retry on the same Paytm page still counts', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  const moid = o.orderId + '-1';
  const res = await site.form('/order/' + o.orderId + '/paytm-return?k=' + o.k, { ORDERID: moid, STATUS: 'TXN_FAILURE' });
  assert.match(res.headers.get('location'), /&c=1$/);

  pt.orders.get(moid).status = 'TXN_FAILURE';
  await site.services.payments.reconcile();
  assert.equal((await site.services.store.get(o.orderId)).attempts[0].state, 'FAILED');
  pt.orders.get(moid).status = 'TXN_SUCCESS';
  await site.services.payments.reconcile();
  assert.equal((await site.services.store.get(o.orderId)).status, 'PAID');
}));

test('the webhook needs a valid checksum and still re-checks with Paytm', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  const ORDERID = o.orderId + '-1';
  const status = async () => (await site.services.store.get(o.orderId)).status;
  assert.equal((await site.form('/paytm/webhook', { MID: 'M1', ORDERID, STATUS: 'TXN_SUCCESS' })).status, 401);
  assert.equal((await site.form('/paytm/webhook', Object.assign(notice({ ORDERID, STATUS: 'TXN_FAILURE' }), { STATUS: 'TXN_SUCCESS' }))).status, 401);
  const good = notice({ ORDERID, STATUS: 'TXN_SUCCESS' });
  assert.equal((await site.form('/paytm/webhook', good)).status, 200);
  assert.equal(await status(), 'PENDING_PAYMENT', 'Paytm itself still says nothing was paid');
  pt.orders.get(ORDERID).status = 'TXN_SUCCESS';
  assert.equal((await site.form('/paytm/webhook', good)).status, 200);
  assert.equal(await status(), 'PAID');
}));

test('an order started with PhonePe is not checked with Paytm', () => withSite(async (site, pt) => {
  const o = await placeOrder(site);
  await site.services.store.update(o.orderId, (x) => { delete x.attempts[0].gateway; }); // as saved before Paytm
  pt.calls.length = 0;
  await site.services.payments.refreshOrder(o.orderId);
  assert.equal(pt.calls.filter((c) => c.url.includes('/v3/order/status')).length, 0);
}, { PHONEPE_CLIENT_ID: '', PHONEPE_CLIENT_SECRET: '' }));
