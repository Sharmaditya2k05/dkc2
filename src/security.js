'use strict';
const crypto = require('crypto');

function safeEqual(a, b) {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  if (x.length !== y.length) return false;
  return crypto.timingSafeEqual(x, y);
}

// Small in-memory rate limiter. Good enough for one site on one or two processes.
function rateLimit({ windowMs, max }) {
  const hits = new Map();
  setInterval(() => {
    const now = Date.now();
    for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
  }, 60 * 1000).unref();
  return function limiter(req, res, next) {
    const key = req.ip || 'unknown';
    const now = Date.now();
    let h = hits.get(key);
    if (!h || h.reset < now) {
      h = { count: 0, reset: now + windowMs };
      hits.set(key, h);
    }
    h.count++;
    if (h.count > max) {
      res.set('Retry-After', String(Math.ceil((h.reset - now) / 1000)));
      return res.status(429).json({ error: 'TOO_MANY_REQUESTS' });
    }
    next();
  };
}

// Rejects form posts and API calls that come from another website.
function sameOrigin(req, res, next) {
  const origin = req.get('origin');
  if (origin) {
    let host = null;
    try { host = new URL(origin).host; } catch (e) { host = null; }
    if (host !== req.get('host')) return res.status(403).json({ error: 'BAD_ORIGIN' });
  }
  next();
}

function securityHeaders({ gateway = 'PHONEPE', phonepeOrigins = [], paytmOrigin = null } = {}) {
  const pp = ['https://*.phonepe.com'].concat(phonepeOrigins).join(' ');
  const base = [
    "default-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'self'",
    "object-src 'none'",
    "style-src 'self' 'unsafe-inline'",
    "font-src 'self' data:",
  ];
  const normal = base.concat([
    "script-src 'self'",
    "img-src 'self' data: https://i.ytimg.com",
    "frame-src https://www.youtube-nocookie.com https://www.youtube.com",
    "connect-src 'self'",
  ]).join('; ');
  // Checkout and order pages load PhonePe's checkout script and PayPage frame.
  // With Paytm they load nothing extra: they only post a form to Paytm's own page.
  const payment = gateway === 'PAYTM' ? normal.replace("form-action 'self'", "form-action 'self' " + paytmOrigin) : base.concat([
    "script-src 'self' " + pp,
    "img-src 'self' data: " + pp,
    'frame-src ' + pp,
    "connect-src 'self' " + pp,
  ]).join('; ');
  return function headers(req, res, next) {
    const isPayment = /^(\/[a-z]{2})?\/(checkout|order\/)/.test(req.path);
    res.set('Content-Security-Policy', isPayment ? payment : normal);
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.set('X-Frame-Options', 'SAMEORIGIN');
    res.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    if (req.secure) res.set('Strict-Transport-Security', 'max-age=15552000');
    next();
  };
}

// HTTP Basic auth for /admin. Locked (503) until ADMIN_PASSWORD is set.
function adminAuth(env) {
  const user = env.ADMIN_USER || 'admin';
  const pass = env.ADMIN_PASSWORD || '';
  return function auth(req, res, next) {
    res.set('Cache-Control', 'no-store');
    res.set('X-Robots-Tag', 'noindex');
    if (!pass) return res.status(503).type('text/plain').send('Admin area is locked: set ADMIN_PASSWORD in the .env file and restart.');
    const header = req.get('authorization') || '';
    const m = /^Basic\s+(.+)$/i.exec(header);
    if (m) {
      const decoded = Buffer.from(m[1], 'base64').toString('utf8');
      const i = decoded.indexOf(':');
      if (i > 0 && safeEqual(decoded.slice(0, i), user) && safeEqual(decoded.slice(i + 1), pass)) return next();
    }
    res.set('WWW-Authenticate', 'Basic realm="DKC admin", charset="UTF-8"');
    res.status(401).type('text/plain').send('Authentication required');
  };
}

function csrfToken(env) {
  return crypto.createHmac('sha256', String(env.ADMIN_PASSWORD || 'unset')).update('csrf:' + (env.ADMIN_USER || 'admin')).digest('hex');
}

module.exports = { safeEqual, rateLimit, sameOrigin, securityHeaders, adminAuth, csrfToken };
