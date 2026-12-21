'use strict';

// Payment logic shared by the checkout, order page, webhook and admin routes.
//
// An order is marked PAID only when the gateway's own status API says it was
// paid in full, or when an admin confirms a UPI QR payment by hand.
// Browser redirects and webhook bodies are never trusted on their own.

const RETRY_WINDOW_MS = 30 * 60 * 1000; // Paytm lets the customer try again on the same payment page
const PENDING_WINDOW_MS = 25 * 60 * 1000; // PayPage links live 20 minutes

// gateways: every known gateway by id. active: the one new payments use.
// Older orders keep being checked with the gateway they were started on.
function createPayments({ store, gateways, active, siteUrl, log = console }) {
  const gatewayOf = (attempt) => gateways[attempt.gateway || 'PHONEPE'];


  function orderUrl(order, extra) {
    return siteUrl + '/order/' + order.id + '?k=' + order.token + (extra || '');
  }

  // Opens a new payment attempt for an unpaid order.
  async function startAttempt(orderId) {
    const order = await store.get(orderId);
    if (!order) throw new Error('ORDER_NOT_FOUND');
    if (order.status !== 'PENDING_PAYMENT') throw new Error('ORDER_NOT_PAYABLE');
    const attemptNo = (order.attempts || []).length + 1;
    if (attemptNo > 15) throw new Error('TOO_MANY_ATTEMPTS');
    const merchantOrderId = order.id + '-' + attemptNo;
    const created = await active.createPayment({
      merchantOrderId,
      amountPaise: order.totalPaise,
      redirectUrl: orderUrl(order, '&back=1'), // PhonePe
      returnUrl: siteUrl + '/order/' + order.id + '/paytm-return?k=' + order.token, // Paytm
      customerRef: order.id,
      mobile: order.customer.mobile,
      udf1: order.id,
      udf2: order.customer.mobile,
    });
    await store.update(orderId, (o) => {
      o.paymentMethod = active.id;
      o.attempts = o.attempts || [];
      o.attempts.push({
        merchantOrderId, gateway: active.id, createdAt: new Date().toISOString(), state: 'PENDING',
        ...(created.phonepeOrderId ? { phonepeOrderId: created.phonepeOrderId } : {}),
      });
    });
    return { merchantOrderId, payPageUrl: created.payPageUrl, payForm: created.payForm };
  }

  function applyStatus(order, attempt, st) {
    attempt.checkedAt = new Date().toISOString();
    if (st.phonepeOrderId) attempt.phonepeOrderId = st.phonepeOrderId;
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
        method: attempt.gateway || 'PHONEPE', at: attempt.checkedAt, reference: attempt.merchantOrderId,
        transactionId: attempt.transactionId, mode: attempt.paymentMode, utr: attempt.utr,
      };
      if (!order.fulfilment) order.fulfilment = 'NEW';
    } else if (st.state === 'FAILED') {
      attempt.state = 'FAILED';
      attempt.errorCode = st.errorCode || null;
    }
  }

  // Worth asking the gateway about again?
  function isOpen(a) {
    const age = Date.now() - Date.parse(a.createdAt);
    if (a.state === 'FAILED') return a.gateway === 'PAYTM' && age < RETRY_WINDOW_MS;
    return a.state === 'PENDING' && age < 24 * 60 * 60 * 1000;
  }

  // Asks the gateway about every attempt that is still open and saves the result.
  // force: also re-check attempts already written off as expired (admin "recheck").
  // only: check just this attempt, whatever its saved state (webhook).
  async function refreshOrder(orderId, { force = false, only = null } = {}) {
    let order = await store.get(orderId);
    if (!order) return null;
    const open = (order.attempts || []).filter((a) => {
      if (a.state === 'COMPLETED') return false;
      if (only) return a.merchantOrderId === only;
      if (force) return a.state === 'PENDING' || a.state === 'EXPIRED' || (a.state === 'FAILED' && a.gateway === 'PAYTM');
      return isOpen(a);
    }).filter((a) => gatewayOf(a) && gatewayOf(a).configured);
    if (!open.length) return order;
    const results = [];
    for (const a of open) {
      try {
        results.push({ id: a.merchantOrderId, st: await gatewayOf(a).orderStatus(a.merchantOrderId) });
      } catch (e) {
        log.warn('[payments] status check failed for ' + a.merchantOrderId + ': ' + e.message);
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
        // An attempt the gateway still calls PENDING after its link expired is treated as abandoned.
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
    if (!Object.values(gateways).some((g) => g.configured)) return 0;
    let checked = 0;
    // Only the newest orders are opened, so this stays cheap as the shop grows.
    for (const o of await store.list({ status: 'PENDING_PAYMENT', limit: 100, maxScan: 300 })) {
      if (Date.now() - Date.parse(o.createdAt) > 48 * 60 * 60 * 1000) break;
      if ((o.attempts || []).some(isOpen)) {
        await refreshOrder(o.id);
        checked++;
      }
    }
    return checked;
  }

  return { startAttempt, refreshOrder, displayState, reconcile, orderUrl };
}

module.exports = { createPayments };
