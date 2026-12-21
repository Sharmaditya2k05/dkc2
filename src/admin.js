'use strict';
const express = require('express');
const { adminAuth, csrfToken, safeEqual, sameOrigin } = require('./security');
const { readEnquiries } = require('./orders');
const { formatINR } = require('./catalog');
const { clean } = require('./validate');

const FULFILMENT = ['NEW', 'PACKED', 'SHIPPED', 'DELIVERED'];

// Order management for the business: /admin (HTTP Basic auth).
function adminRoutes({ env, store, storage, payments, gateway, phonepe, gatewayLabel, upi }) {
  const router = express.Router();
  router.use(adminAuth(env));
  const token = csrfToken(env);

  router.use((req, res, next) => {
    res.locals.csrf = token;
    res.locals.money = formatINR;
    res.locals.FULFILMENT = FULFILMENT;
    res.locals.payLabel = (method) => (method === 'UPI_QR' ? 'UPI QR' : gatewayLabel(method));
    res.locals.noindex = true;
    if (req.method === 'POST') {
      if (!safeEqual(String((req.body && req.body._csrf) || ''), token)) return res.status(403).type('text/plain').send('Form expired. Go back, reload the page and try again.');
      return sameOrigin(req, res, next);
    }
    next();
  });

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

  function summary(o) {
    const attempts = o.attempts || [];
    return {
      o,
      upiClaim: o.status === 'PENDING_PAYMENT' && o.upi && o.upi.utr,
      openAttempt: attempts.some((a) => a.state === 'PENDING'),
    };
  }

  router.get('/', wrap(async (req, res) => {
    const filter = ['PAID', 'PENDING_PAYMENT', 'CANCELLED'].includes(req.query.status) ? req.query.status : null;
    const all = await store.list({ limit: 1000 });
    const orders = (filter ? all.filter((o) => o.status === filter) : all).slice(0, 300).map(summary);
    const counts = { PAID: 0, PENDING_PAYMENT: 0, CANCELLED: 0, toShip: 0, upiClaims: 0 };
    for (const o of all) {
      counts[o.status] = (counts[o.status] || 0) + 1;
      if (o.status === 'PAID' && (!o.fulfilment || o.fulfilment === 'NEW' || o.fulfilment === 'PACKED')) counts.toShip++;
      if (o.status === 'PENDING_PAYMENT' && o.upi && o.upi.utr) counts.upiClaims++;
    }
    res.render('admin/orders', {
      title: 'Orders', orders, filter, counts,
      gateway: gateway.label + (gateway.configured ? (gateway.production ? ': LIVE' : ': TEST MODE') : ': not configured'),
      webhook: gateway.id === 'PAYTM' || phonepe.webhookConfigured, // Paytm's are signed with the merchant key
      upi, storageKind: storage.kind,
    });
  }));

  router.get('/orders/:id', wrap(async (req, res, next) => {
    const o = await store.get(req.params.id);
    if (!o) return next();
    res.render('admin/order', { title: o.id, o, saved: req.query.saved === '1', msg: req.query.msg || null, customerLink: payments.orderUrl(o) });
  }));

  router.post('/orders/:id/recheck', wrap(async (req, res, next) => {
    if (!(await store.get(req.params.id))) return next();
    await payments.refreshOrder(req.params.id, { force: true });
    res.redirect(303, '/admin/orders/' + req.params.id + '?saved=1');
  }));

  router.post('/orders/:id/fulfilment', wrap(async (req, res, next) => {
    const b = req.body || {};
    const o = await store.update(req.params.id, (x) => {
      if (FULFILMENT.includes(b.fulfilment)) x.fulfilment = b.fulfilment;
      x.tracking = clean(b.tracking, 120) || null;
      x.adminNote = clean(b.adminNote, 500) || null;
    });
    if (!o) return next();
    res.redirect(303, '/admin/orders/' + o.id + '?saved=1');
  }));

  // Confirm a UPI QR payment after seeing it in the bank / UPI app.
  router.post('/orders/:id/mark-paid', wrap(async (req, res, next) => {
    const b = req.body || {};
    const utr = String(b.utr || '').replace(/\s+/g, '');
    const existing = await store.get(req.params.id);
    if (!existing) return next();
    if (existing.status === 'PAID') return res.redirect(303, '/admin/orders/' + existing.id + '?msg=' + encodeURIComponent('Already paid.'));
    if (!/^[A-Za-z0-9]{8,22}$/.test(utr)) return res.redirect(303, '/admin/orders/' + existing.id + '?msg=' + encodeURIComponent('Enter the UPI reference (UTR) from your bank statement, 8 to 22 letters or digits.'));
    if (b.confirm !== 'yes') return res.redirect(303, '/admin/orders/' + existing.id + '?msg=' + encodeURIComponent('Tick the box to confirm you saw the money in the account.'));
    await store.update(existing.id, (x) => {
      if (x.status === 'PAID') return false;
      x.status = 'PAID';
      x.paid = { method: 'UPI_QR', at: new Date().toISOString(), reference: utr, utr, mode: 'UPI_QR', by: 'admin' };
      if (!x.fulfilment) x.fulfilment = 'NEW';
    });
    res.redirect(303, '/admin/orders/' + existing.id + '?saved=1');
  }));

  router.post('/orders/:id/cancel', wrap(async (req, res, next) => {
    const existing = await store.get(req.params.id);
    if (!existing) return next();
    if (existing.status === 'PAID') return res.redirect(303, '/admin/orders/' + existing.id + '?msg=' + encodeURIComponent('Paid orders cannot be cancelled here. Refund from the ' + gatewayLabel(existing.paid && existing.paid.method === 'UPI_QR' ? gateway.id : existing.paid.method) + ' dashboard first.'));
    await store.update(existing.id, (x) => { if (x.status === 'PAID') return false; x.status = 'CANCELLED'; });
    res.redirect(303, '/admin/orders/' + existing.id + '?saved=1');
  }));

  router.get('/enquiries', wrap(async (req, res) => {
    res.render('admin/enquiries', { title: 'Enquiries', enquiries: await readEnquiries(storage) });
  }));

  router.get('/orders.csv', wrap(async (req, res) => {
    const esc = (v) => {
      let s = v == null ? '' : String(v);
      if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formula injection
      return '"' + s.replace(/"/g, '""') + '"';
    };
    const rows = [['Order', 'Date', 'Status', 'Method', 'Total (INR)', 'Name', 'Mobile', 'Email', 'Address', 'City', 'State', 'PIN', 'Items', 'Payment ref', 'Delivery status', 'Tracking']];
    for (const o of await store.list({ limit: 5000 })) {
      const c = o.customer || {};
      rows.push([o.id, o.createdAt, o.status, (o.paid && o.paid.method) || o.paymentMethod, (o.totalPaise / 100).toFixed(2), c.name, c.mobile, c.email,
        [c.address1, c.address2].filter(Boolean).join(', '), c.city, c.state, c.pincode,
        (o.items || []).map((i) => i.qty + ' x ' + i.title).join('; '), (o.paid && (o.paid.transactionId || o.paid.reference)) || '', o.fulfilment || '', o.tracking || '']);
    }
    res.set('Content-Disposition', 'attachment; filename="orders.csv"');
    res.type('text/csv').send('﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n'));
  }));

  router.use((req, res) => res.status(404).type('text/plain').send('Not found'));
  return router;
}

module.exports = adminRoutes;
