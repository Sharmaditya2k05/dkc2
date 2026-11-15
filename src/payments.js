'use strict';

// Payment logic shared by the checkout, order page, webhook and admin routes.
//
// An order is marked PAID only when PhonePe's Order Status API says COMPLETED
// for the full order amount, or when an admin confirms a UPI QR payment by hand.
// Browser redirects and webhook bodies are never trusted on their own.

const PENDING_WINDOW_MS = 25 * 60 * 1000; // PayPage links live 20 minutes

function createPayments({ store, phonepe, siteUrl, log = console }) {
  function orderUrl(order, extra) {
    return siteUrl + '/order/' + order.id + '?k=' + order.token + (extra || '');
  }

  // Opens a new PhonePe payment attempt for an unpaid order.
  async function startPhonePeAttempt(orderId) {
    const order = await store.get(orderId);
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.status !== 'PENDING_PAYMENT') throw new Error('ORDER_NOT_PAYABLE');
    const attemptNo = (order.attempts || []).length + 1;
    if (attemptNo > 15) throw new Error('TOO_MANY_ATTEMPTS');
    const merchantOrderId = order.id + '-' + attemptNo;
    const created = await phonepe.createPayment({
      merchantOrderId,
      amountPaise: order.totalPaise,
      redirectUrl: orderUrl(order, '&back=1'),
      udf1: order.id,
      udf2: order.customer.mobile,
    });
    await store.update(orderId, (o) => {
      o.paymentMethod = 'PHONEPE';
      o.attempts = o.attempts || [];
      o.attempts.push({
        merchantOrderId, createdAt: new Date().toISOString(), state: 'PENDING',
        phonepeOrderId: created.phonepeOrderId || null,
      });
    });
    return { merchantOrderId, payPageUrl: created.payPageUrl };
  }

  function applyStatus(order, attempt, st) {
    attempt.checkedAt = new Date().toISOString();
    attempt.phonepeOrderId = st.phonepeOrderId || attempt.phonepeOrderId || null;
    attempt.transactionId = st.transactionId || attempt.transactionId || null;
    attempt.paymentMode = st.paymentMode || attempt.paymentMode || null;
    attempt.utr = st.utr || attempt.utr || null;
    if (st.state === 'COMPLETED') {
      if (st.amountPaise !== order.totalPaise) {
        attempt.state = 'MISMATCH';
        attempt.paidPaise = st.amountPaise;
        order.flag = 'AMOUNT_MISMATCH';
        return;
      }
      attempt.state = 'COMPLETED';
      if (order.status === 'PAID') {
        if (order.paid && order.paid.reference !== attempt.merchantOrderId) order.flag = 'DUPLICATE_PAYMENT';
        return;
      }
      if (order.status === 'CANCELLED') order.flag = 'PAID_AFTER_CANCEL';
      order.status = 'PAID';
      order.paid = {
        method: 'PHONEPE', at: attempt.checkedAt, reference: attempt.merchantOrderId,
        transactionId: attempt.transactionId, mode: attempt.paymentMode, utr: attempt.utr,
      };
      if (!order.fulfilment) order.fulfilment = 'NEW';
    } else if (st.state === 'FAILED') {
      attempt.state = 'FAILED';
      attempt.errorCode = st.errorCode || null;
    }
  }

  // Asks PhonePe about every attempt that is still open and saves the result.
  // force: also re-check attempts already written off as expired (admin "recheck").
  // only: check just this attempt, whatever its saved state (webhook).
  async function refreshOrder(orderId, { force = false, only = null } = {}) {
    let order = await store.get(orderId);
    if (!order) return null;
    const open = (order.attempts || []).filter((a) => {
      if (a.state === 'COMPLETED') return false;
      if (only) return a.merchantOrderId === only;
      if (force) return a.state === 'PENDING' || a.state === 'EXPIRED';
      return a.state === 'PENDING' && Date.now() - Date.parse(a.createdAt) < 24 * 60 * 60 * 1000;
    });
    if (!open.length || !phonepe.configured) return order;
    const results = [];
    for (const a of open) {
      try {
        results.push({ id: a.merchantOrderId, st: await phonepe.orderStatus(a.merchantOrderId) });
      } catch (e) {
        log.warn('[phonepe] status check failed for ' + a.merchantOrderId + ': ' + e.message);
      }
    }
    if (!results.length) return order;
    order = await store.update(orderId, (o) => {
      for (const r of results) {
        const att = (o.attempts || []).find((x) => x.merchantOrderId === r.id);
        if (att && att.state !== 'COMPLETED') {
          if (r.st.state === 'PENDING' && att.state !== 'PENDING') continue; // nothing new
          applyStatus(o, att, r.st);
        }
        // An attempt PhonePe still calls PENDING after its link expired is treated as abandoned.
        if (att && att.state === 'PENDING' && Date.now() - Date.parse(att.createdAt) > 60 * 60 * 1000) att.state = 'EXPIRED';
      }
    });
    return order;
  }

  // What the customer should see.
  function displayState(order, { userCancelled = false } = {}) {
    if (order.status === 'PAID') return 'paid';
    if (order.status === 'CANCELLED') return 'cancelled';
    const attempts = order.attempts || [];
    const live = attempts.some((a) => a.state === 'PENDING' && Date.now() - Date.parse(a.createdAt) < PENDING_WINDOW_MS);
    if (live && !userCancelled) return 'pending';
    if (order.upi && order.upi.utr) return 'verifying';
    const last = attempts[attempts.length - 1];
    if (last && last.state === 'FAILED') return 'failed';
    return 'unpaid';
  }

  // Background safety net: re-check recent unpaid orders (covers a missed webhook
  // when the customer closed the browser before coming back to the site).
  async function reconcile() {
    if (!phonepe.configured) return 0;
    let checked = 0;
    // Only the newest orders are opened, so this stays cheap as the shop grows.
    for (const o of await store.list({ status: 'PENDING_PAYMENT', limit: 100, maxScan: 300 })) {
      if (Date.now() - Date.parse(o.createdAt) > 48 * 60 * 60 * 1000) break;
      if ((o.attempts || []).some((a) => a.state === 'PENDING')) {
        await refreshOrder(o.id);
        checked++;
      }
    }
    return checked;
  }

  return { startPhonePeAttempt, refreshOrder, displayState, reconcile, orderUrl };
}

module.exports = { createPayments };
