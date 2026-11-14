'use strict';
// A stand-in for PhonePe, for trying the checkout on your own computer without
// PhonePe credentials. It never runs as part of the real site.
//
//   1. npm run fake-phonepe
//   2. in .env:  PHONEPE_ENV=sandbox
//                PHONEPE_BASE_URL=http://localhost:4100
//                PHONEPE_CLIENT_ID=fake   PHONEPE_CLIENT_SECRET=fake
//   3. npm start, then place an order.
const http = require('http');

const port = Number(process.env.FAKE_PHONEPE_PORT) || 4100;
const orders = new Map(); // merchantOrderId -> { amount, state, redirectUrl, txn }

function send(res, status, body, type) {
  const data = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'Content-Type': type || 'application/json', 'Access-Control-Allow-Origin': '*' });
  res.end(data);
}

function readBody(req) {
  return new Promise((resolve) => {
    let b = '';
    req.on('data', (c) => { b += c; });
    req.on('end', () => resolve(b));
  });
}

const CHECKOUT_JS = `
(function () {
  var frame = null, cb = null;
  function close() { if (frame) { frame.remove(); frame = null; } }
  window.addEventListener('message', function (e) {
    if (!e.data || e.data.source !== 'fake-phonepe' || !frame) return;
    close();
    if (cb) cb(e.data.result);
  });
  window.PhonePeCheckout = {
    transact: function (o) {
      if (o.type !== 'IFRAME') { window.location.href = o.tokenUrl; return; }
      cb = o.callback;
      frame = document.createElement('iframe');
      frame.src = o.tokenUrl + '&frame=1';
      frame.title = 'PhonePe (test double)';
      frame.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;border:0;z-index:9999;background:rgba(0,0,0,.6)';
      document.body.appendChild(frame);
    },
    closePage: close
  };
})();`;

function payPage(id, o, framed) {
  const rupees = (o.amount / 100).toFixed(2);
  return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>PhonePe test double</title>
<style>body{font-family:system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:${framed ? 'transparent' : '#f3eefc'}}
.box{background:#fff;border-radius:16px;padding:26px;width:min(360px,92vw);box-shadow:0 20px 60px rgba(0,0,0,.35);text-align:center}
h1{font-size:1.1rem;color:#5f259f;margin:0 0 4px}p{margin:.3em 0;color:#444}.amt{font-size:2rem;font-weight:800;color:#111}
button{display:block;width:100%;margin-top:10px;padding:12px;border-radius:10px;border:0;font:inherit;font-weight:700;cursor:pointer}
#ok{background:#5f259f;color:#fff}#fail{background:#fde0dd;color:#7a1410}#cancel{background:#eee}</style>
<div class="box"><h1>PhonePe (test double, no real money)</h1><p>${id}</p><p class="amt">₹${rupees}</p>
<button id="ok">Pay ₹${rupees}</button><button id="fail">Simulate failed payment</button><button id="cancel">Cancel</button></div>
<script>
var framed=${framed ? 'true' : 'false'}, back=${JSON.stringify(o.redirectUrl)};
function done(action){fetch('/_act?o=${encodeURIComponent(id)}&a='+action,{method:'POST'}).then(function(){
  if(framed){parent.postMessage({source:'fake-phonepe',result:action==='cancel'?'USER_CANCEL':'CONCLUDED'},'*');}else{location.href=back;}});}
document.getElementById('ok').onclick=function(){done('pay')};
document.getElementById('fail').onclick=function(){done('fail')};
document.getElementById('cancel').onclick=function(){done('cancel')};
</script>`;
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://localhost:' + port);
  if (req.method === 'OPTIONS') return send(res, 204, '');
  if (req.method === 'POST' && u.pathname === '/v1/oauth/token') {
    return send(res, 200, { access_token: 'fake-token-' + Date.now(), token_type: 'O-Bearer', expires_at: Math.floor(Date.now() / 1000) + 3600 });
  }
  if (req.method === 'POST' && u.pathname === '/checkout/v2/pay') {
    if (!/^O-Bearer fake-token-/.test(req.headers.authorization || '')) return send(res, 401, { code: 'UNAUTHORIZED' });
    let body;
    try { body = JSON.parse(await readBody(req)); } catch (e) { return send(res, 400, { code: 'BAD_REQUEST' }); }
    if (orders.has(body.merchantOrderId)) return send(res, 400, { code: 'BAD_REQUEST', message: 'Duplicate merchantOrderId' });
    orders.set(body.merchantOrderId, { amount: body.amount, state: 'PENDING', redirectUrl: body.paymentFlow.merchantUrls.redirectUrl, txn: null });
    return send(res, 200, {
      orderId: 'OMO' + Date.now(), state: 'PENDING', expireAt: Date.now() + 1200000,
      redirectUrl: 'http://localhost:' + port + '/paypage?o=' + encodeURIComponent(body.merchantOrderId),
    });
  }
  const m = /^\/checkout\/v2\/order\/([^/]+)\/status$/.exec(u.pathname);
  if (req.method === 'GET' && m) {
    const o = orders.get(decodeURIComponent(m[1]));
    if (!o) return send(res, 400, { code: 'INVALID_MERCHANT_ORDER_ID', message: 'No entry found for given merchant order id' });
    return send(res, 200, {
      orderId: 'OMO-' + m[1], state: o.state, amount: o.amount, expireAt: Date.now() + 600000,
      paymentDetails: o.txn ? [{ transactionId: o.txn, paymentMode: 'UPI_QR', timestamp: Date.now(), amount: o.amount, state: o.state, rail: { type: 'UPI', utr: '4' + String(Date.now()).slice(-11) } }] : [],
    });
  }
  if (req.method === 'GET' && u.pathname === '/web/bundle/checkout.js') return send(res, 200, CHECKOUT_JS, 'application/javascript');
  if (req.method === 'GET' && u.pathname === '/paypage') {
    const id = u.searchParams.get('o');
    const o = orders.get(id);
    if (!o) return send(res, 404, 'Unknown order', 'text/plain');
    return send(res, 200, payPage(id, o, u.searchParams.get('frame') === '1'), 'text/html; charset=utf-8');
  }
  if (req.method === 'POST' && u.pathname === '/_act') {
    const o = orders.get(u.searchParams.get('o'));
    const a = u.searchParams.get('a');
    if (o && a === 'pay') { o.state = 'COMPLETED'; o.txn = 'OM' + Date.now(); }
    if (o && a === 'fail') { o.state = 'FAILED'; o.txn = 'OM' + Date.now(); }
    return send(res, 200, { ok: true });
  }
  send(res, 404, { code: 'NOT_FOUND' });
});

server.listen(port, () => console.log('Fake PhonePe listening on http://localhost:' + port + ' (test double, no real payments)'));
