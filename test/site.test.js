'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const { startSite, customer } = require('./helpers');
const { formatINR } = require('../src/catalog');

let site;
before(async () => { site = await startSite(); });
after(async () => { await site.close(); });

const basic = (u, p) => ({ Authorization: 'Basic ' + Buffer.from(u + ':' + p).toString('base64') });
const TRICHO = 'tricho-dkc'; // ₹680
const OWDC = 'owdc-dkc-original-waste-decomposer'; // ₹150

async function placeOrder(items, method = 'PHONEPE', extra = {}) {
  const res = await site.post('/api/checkout', Object.assign({ items, customer, method }, extra));
  return { res, json: await res.json() };
}

test('every public page renders, in English and Hindi', async () => {
  const pages = ['/', '/shop', '/product/' + TRICHO, '/cart', '/checkout', '/about-us', '/key-contributions', '/kachra-mitra-dkc',
    '/our-kisan-sevaks', '/product-videos', '/certificates', '/contact-us', '/privacy-policy', '/terms-and-conditions',
    '/refund-policy', '/shipping-policy'];
  for (const p of pages) {
    for (const prefix of ['', '/hi']) {
      const res = await site.get(prefix + p);
      assert.equal(res.status, 200, prefix + p);
      const html = await res.text();
      assert.match(html, /<\/html>\s*$/, prefix + p + ' rendered completely');
    }
  }
  const hi = await (await site.get('/hi/shop')).text();
  assert.match(hi, /दुकान/);
  assert.match(hi, /href="\/hi\/product\//);
});

test('unknown pages give 404 and old product addresses redirect', async () => {
  assert.equal((await site.get('/no-such-page')).status, 404);
  const legacy = await site.get('/tricho-dkc-');
  assert.equal(legacy.status, 301);
  assert.equal(legacy.headers.get('location'), '/product/' + TRICHO);
  const godaddy = await site.get('/new-products');
  assert.equal(godaddy.headers.get('location'), '/shop');
  const shopNow = await site.get('/shop-now%3Aorder-%E0%A4%91%E0%A4%B0%E0%A5%8D%E0%A4%A1%E0%A4%B0-%E0%A4%95%E0%A4%B0%E0%A5%87%E0%A4%82');
  assert.equal(shopNow.headers.get('location'), '/shop');
});

test('security headers are set and payment pages allow PhonePe only', async () => {
  const home = await site.get('/');
  assert.match(home.headers.get('content-security-policy'), /script-src 'self';/);
  assert.equal(home.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(home.headers.get('x-powered-by'), null);
  const checkout = await site.get('/hi/checkout');
  assert.match(checkout.headers.get('content-security-policy'), /script-src 'self' https:\/\/\*\.phonepe\.com/);
});

test('quotes use server prices and reject bad carts', async () => {
  const ok = await (await site.post('/api/quote', { items: [{ slug: TRICHO, qty: 2 }, { slug: OWDC, qty: 1, unitPaise: 1 }] })).json();
  assert.equal(ok.subtotalPaise, 68000 * 2 + 15000);
  assert.equal(ok.totalPaise, ok.subtotalPaise + ok.shippingPaise);
  for (const items of [[], [{ slug: 'nope', qty: 1 }], [{ slug: TRICHO, qty: 0 }], [{ slug: TRICHO, qty: 9999 }], [{ slug: TRICHO, qty: 1.5 }], 'x']) {
    assert.equal((await site.post('/api/quote', { items })).status, 400);
  }
  assert.equal(formatINR(123456700), '₹12,34,567');
  assert.equal(formatINR(68050), '₹680.50');
});

test('checkout validates the customer', async () => {
  const res = await site.post('/api/checkout', { items: [{ slug: TRICHO, qty: 1 }], customer: Object.assign({}, customer, { mobile: '12345', pincode: '0123' }), method: 'PHONEPE' });
  assert.equal(res.status, 400);
  const j = await res.json();
  assert.deepEqual(Object.keys(j.fields).sort(), ['mobile', 'pincode']);
});

test('PhonePe payment: order is paid only after PhonePe confirms the full amount', async () => {
  const before = site.pp.calls.length;
  const { res, json } = await placeOrder([{ slug: TRICHO, qty: 2, unitPaise: 1 }]);
  assert.equal(res.status, 200);
  assert.match(json.payPageUrl, /^https:\/\/mercury-uat\.phonepe\.com\//);
  const order = (await site.services.store.get(json.orderId));
  assert.equal(order.totalPaise, 136000, 'price comes from the catalogue, not the browser');
  assert.equal(order.status, 'PENDING_PAYMENT');

  const pay = site.pp.calls.slice(before).find((c) => c.url.endsWith('/checkout/v2/pay'));
  assert.equal(pay.headers.Authorization, 'O-Bearer tok1');
  const body = JSON.parse(pay.body);
  assert.equal(body.merchantOrderId, order.id + '-1');
  assert.equal(body.amount, 136000);
  assert.equal(body.paymentFlow.type, 'PG_CHECKOUT');
  assert.equal(body.paymentFlow.merchantUrls.redirectUrl, 'https://shop.example.test/order/' + order.id + '?k=' + order.token + '&back=1');
  assert.ok(!pay.body.includes('secret'), 'client secret never goes into the pay request');

  // The order page needs the secret link.
  assert.equal((await site.get('/order/' + order.id)).status, 404);
  assert.equal((await site.get('/order/' + order.id + '?k=wrong')).status, 404);

  // Still pending at PhonePe.
  let st = await (await site.get('/api/order/' + order.id + '/status?k=' + order.token)).json();
  assert.equal(st.state, 'pending');
  assert.equal(st.paid, null);

  // PhonePe says completed.
  site.pp.orders.get(order.id + '-1').state = 'COMPLETED';
  const page = await site.get('/order/' + order.id + '?k=' + order.token);
  assert.equal(page.status, 200);
  assert.match(await page.text(), /Payment successful/);
  const paid = (await site.services.store.get(order.id));
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.paid.transactionId, 'OM123');
  assert.equal(paid.fulfilment, 'NEW');

  // A paid order cannot be paid again.
  const again = await site.post('/api/order/' + order.id + '/pay?k=' + order.token, {});
  assert.equal(again.status, 409);
});

test('a completed payment for the wrong amount does not mark the order paid', async () => {
  const { json } = await placeOrder([{ slug: OWDC, qty: 1 }]);
  const o = site.pp.orders.get(json.orderId + '-1');
  o.state = 'COMPLETED';
  o.reportAmount = 100;
  const st = await (await site.get('/api/order/' + json.orderId + '/status?k=' + (await site.services.store.get(json.orderId)).token)).json();
  assert.notEqual(st.state, 'paid');
  const saved = (await site.services.store.get(json.orderId));
  assert.equal(saved.status, 'PENDING_PAYMENT');
  assert.equal(saved.flag, 'AMOUNT_MISMATCH');
});

test('failed payment can be retried with a new PhonePe attempt', async () => {
  const { json } = await placeOrder([{ slug: OWDC, qty: 3 }]);
  const order = (await site.services.store.get(json.orderId));
  site.pp.orders.get(order.id + '-1').state = 'FAILED';
  const html = await (await site.get('/order/' + order.id + '?k=' + order.token)).text();
  assert.match(html, /Payment not completed/);
  assert.match(html, /id="retry-pay"/);
  const retry = await site.post('/api/order/' + order.id + '/pay?k=' + order.token, {});
  assert.equal(retry.status, 200);
  assert.ok(site.pp.orders.has(order.id + '-2'));
  site.pp.orders.get(order.id + '-2').state = 'COMPLETED';
  const st = await (await site.get('/api/order/' + order.id + '/status?k=' + order.token)).json();
  assert.equal(st.state, 'paid');
});

test('webhook needs the configured credentials and re-checks with PhonePe', async () => {
  const { json } = await placeOrder([{ slug: OWDC, qty: 1 }]);
  const moid = json.orderId + '-1';
  const payload = { event: 'checkout.order.completed', payload: { merchantOrderId: moid, state: 'COMPLETED', amount: 15000 } };

  assert.equal((await site.post('/phonepe/webhook', payload)).status, 401);
  assert.equal((await site.post('/phonepe/webhook', payload, { Authorization: 'wrong' })).status, 401);

  const auth = crypto.createHash('sha256').update('hookuser:hookpass').digest('hex');
  // A forged "completed" webhook changes nothing while PhonePe itself still says pending.
  assert.equal((await site.post('/phonepe/webhook', payload, { Authorization: auth })).status, 200);
  assert.equal((await site.services.store.get(json.orderId)).status, 'PENDING_PAYMENT');

  site.pp.orders.get(moid).state = 'COMPLETED';
  assert.equal((await site.post('/phonepe/webhook', payload, { Authorization: auth })).status, 200);
  assert.equal((await site.services.store.get(json.orderId)).status, 'PAID');
});

test('UPI QR order: customer submits UTR, admin confirms', async () => {
  const { res, json } = await placeOrder([{ slug: TRICHO, qty: 1 }], 'UPI_QR');
  assert.equal(res.status, 200);
  assert.equal(json.payPageUrl, undefined);
  const order = (await site.services.store.get(json.orderId));

  const qr = await site.get('/order/' + order.id + '/upi-qr.svg?k=' + order.token);
  assert.equal(qr.status, 200);
  assert.match(qr.headers.get('content-type'), /image\/svg\+xml/);
  assert.equal((await site.get('/order/' + order.id + '/upi-qr.svg?k=bad')).status, 404);

  const page = await (await site.get('/order/' + order.id + '?k=' + order.token)).text();
  assert.match(page, /mab\.037213000550243@axisbank/);
  assert.match(page, /upi:\/\/pay\?pa=mab\.037213000550243@axisbank&amp;pn=Dr%20Krishan%20Chandra&amp;am=680\.00&amp;cu=INR&amp;tn=Order%20/);

  const bad = await site.form('/order/' + order.id + '/upi-utr', { k: order.token, utr: '12' });
  assert.match(bad.headers.get('location'), /utr=bad/);
  const good = await site.form('/order/' + order.id + '/upi-utr', { k: order.token, utr: '4123 4567 8901' });
  assert.equal(good.status, 303);
  assert.equal((await site.services.store.get(order.id)).upi.utr, '412345678901');
  assert.equal((await site.services.store.get(order.id)).status, 'PENDING_PAYMENT', 'a customer cannot mark their own order paid');
  assert.match(await (await site.get('/order/' + order.id + '?k=' + order.token)).text(), /verifying your UPI payment/);

  // Admin confirms.
  const auth = basic('admin', 'correct horse battery');
  const adminPage = await (await site.get('/admin/orders/' + order.id, { headers: auth })).text();
  const csrf = /name="_csrf" value="([a-f0-9]+)"/.exec(adminPage)[1];
  const noCsrf = await site.form('/admin/orders/' + order.id + '/mark-paid', { utr: '412345678901', confirm: 'yes' }, auth);
  assert.equal(noCsrf.status, 403);
  const ok = await site.form('/admin/orders/' + order.id + '/mark-paid', { _csrf: csrf, utr: '412345678901', confirm: 'yes' }, auth);
  assert.equal(ok.status, 303);
  const paid = (await site.services.store.get(order.id));
  assert.equal(paid.status, 'PAID');
  assert.equal(paid.paid.method, 'UPI_QR');
});

test('admin area is protected', async () => {
  assert.equal((await site.get('/admin')).status, 401);
  assert.equal((await site.get('/admin', { headers: basic('admin', 'wrong') })).status, 401);
  const ok = await site.get('/admin', { headers: basic('admin', 'correct horse battery') });
  assert.equal(ok.status, 200);
  assert.match(await ok.text(), /PhonePe: TEST MODE/);
  const csv = await site.get('/admin/orders.csv', { headers: basic('admin', 'correct horse battery') });
  assert.match(await csv.text(), /Ramesh Kumar/);

  const locked = await startSite({ ADMIN_PASSWORD: '' });
  try {
    assert.equal((await locked.get('/admin', { headers: basic('admin', '') })).status, 503);
  } finally { await locked.close(); }
});

test('requests from another website are refused', async () => {
  const res = await site.post('/api/checkout', { items: [{ slug: TRICHO, qty: 1 }], customer, method: 'PHONEPE' }, { Origin: 'https://evil.example' });
  assert.equal(res.status, 403);
});

test('contact form stores enquiries and ignores bots', async () => {
  const bad = await site.form('/contact-us', { name: 'A', phone: '123', message: '' });
  assert.equal(bad.status, 400);
  const ok = await site.form('/contact-us', { name: 'Sita Devi', phone: '9876543210', email: '', message: 'Need OWDC for 5 acres <script>' });
  assert.equal(ok.status, 303);
  const list = await (await site.get('/admin/enquiries', { headers: basic('admin', 'correct horse battery') })).text();
  assert.match(list, /Sita Devi/);
  assert.match(list, /&lt;script&gt;/);
  assert.ok(!list.includes('<script>'), 'messages are escaped');
});

test('without PhonePe credentials the gateway is off but UPI QR still works', async () => {
  const s = await startSite({ PHONEPE_CLIENT_ID: '', PHONEPE_CLIENT_SECRET: '' });
  try {
    const res = await s.post('/api/checkout', { items: [{ slug: TRICHO, qty: 1 }], customer, method: 'PHONEPE' });
    assert.equal(res.status, 503);
    const upi = await s.post('/api/checkout', { items: [{ slug: TRICHO, qty: 1 }], customer, method: 'UPI_QR' });
    assert.equal(upi.status, 200);
    const health = await (await s.get('/healthz')).json();
    assert.equal(health.phonepe, 'not-configured');
  } finally { await s.close(); }
});
