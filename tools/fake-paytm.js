'use strict';
// A stand-in for Paytm, for trying the checkout on your own computer without
// Paytm credentials. It never runs as part of the real site.
//
//   1. npm run fake-paytm
//   2. in .env:  PAYTM_ENV=staging
//                PAYTM_BASE_URL=http://localhost:4300
//                PAYTM_MID=FAKEMID   PAYTM_MERCHANT_KEY="fake-key-16chars"
//   3. npm start, then place an order.
const http = require('http');
const { sign, verify, formText } = require('../src/paytm');

const port = Number(process.env.FAKE_PAYTM_PORT) || 4300;
const KEY = 'fake-key-16chars';
const orders = new Map(); // orderId -> { mid, value, callbackUrl, token, status, txn }

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const read = (req) => new Promise((resolve) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => resolve(b)); });
const html = (res, body) => { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end('<!doctype html><meta name="viewport" content="width=device-width"><title>Fake Paytm</title><body style="font-family:sans-serif;max-width:360px;margin:60px auto">' + body); };
const json = (res, body) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ head: {}, body })); };
const result = (resultStatus, resultCode, resultMsg) => ({ resultInfo: { resultStatus, resultCode, resultMsg } });

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost:' + port);
  const raw = await read(req);
  if (u.pathname === '/theia/api/v1/initiateTransaction' || u.pathname === '/v3/order/status') {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return json(res, result('F', '1001', 'Request parameters are not valid')); }
    if (!verify(JSON.stringify(m.body), KEY, m.head.signature)) return json(res, result('F', '2005', 'Checksum provided is invalid'));
    const id = m.body.orderId;
    if (u.pathname === '/v3/order/status') {
      const o = orders.get(id);
      if (!o || !o.status) return json(res, result('NO_RECORD_FOUND', '331', 'No Record Found'));
      const ok = o.status === 'TXN_SUCCESS';
      return json(res, Object.assign(result(o.status, ok ? '01' : '227', ok ? 'Txn Success' : 'Declined by the bank'),
        { mid: o.mid, orderId: id, txnId: o.txn, txnAmount: o.value, paymentMode: 'UPI', bankTxnId: '412345678901' }));
    }
    const token = 'token' + Date.now();
    orders.set(id, { mid: m.body.mid, value: m.body.txnAmount.value, callbackUrl: m.body.callbackUrl, token });
    return json(res, Object.assign(result('S', '0000', 'Success'), { txnToken: token }));
  }
  const form = Object.fromEntries(new URLSearchParams(raw));
  const o = orders.get(form.orderId);
  if (!o || form.txnToken !== o.token) { res.writeHead(400); return res.end('Unknown order or token'); }
  if (u.pathname === '/theia/api/v1/showPaymentPage') {
    const hidden = '<input type="hidden" name="orderId" value="' + esc(form.orderId) + '"><input type="hidden" name="txnToken" value="' + esc(o.token) + '">';
    return html(res, '<h1>Fake Paytm</h1><p>No real money.</p><p>' + esc(form.orderId) + ' · ₹' + esc(o.value) + '</p><form method="post" action="/act">' + hidden +
      '<button name="a" value="pay">Pay</button> <button name="a" value="fail">Simulate failed payment</button> <button name="a" value="cancel">Cancel</button></form>');
  }
  if (u.pathname === '/act') {
    o.txn = 'FAKE' + Date.now();
    if (form.a !== 'cancel') o.status = form.a === 'pay' ? 'TXN_SUCCESS' : 'TXN_FAILURE';
    const back = {
      ORDERID: form.orderId, MID: o.mid, TXNID: o.txn, TXNAMOUNT: o.value, CURRENCY: 'INR',
      STATUS: form.a === 'pay' ? 'TXN_SUCCESS' : 'TXN_FAILURE', RESPCODE: { pay: '01', fail: '227', cancel: '141' }[form.a],
    };
    back.CHECKSUMHASH = sign(formText(back), KEY);
    return html(res, '<form id="f" method="post" action="' + esc(o.callbackUrl) + '">' +
      Object.entries(back).map(([k, v]) => '<input type="hidden" name="' + k + '" value="' + esc(v) + '">').join('') +
      '</form><script>document.getElementById("f").submit()</script>');
  }
  res.writeHead(404); res.end('Not found');
});

server.listen(port, () => console.log('Fake Paytm on http://localhost:' + port + ' (merchant key: ' + KEY + ')'));
