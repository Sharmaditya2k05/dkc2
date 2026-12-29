'use strict';
const path = require('path');
const fs = require('fs');
const express = require('express');
const QRCode = require('qrcode');

const config = require('./config');
const content = require('./content');
const { translator, clientStrings, fill, LANGS, LANG_PREFIX, isLang } = require('./i18n');
const { loadCatalog, formatINR } = require('./catalog');
const { createOrderStore, appendEnquiry } = require('./orders');
const { createStorage } = require('./storage');
const { createPhonePe } = require('./phonepe');
const { createPaytm } = require('./paytm');
const { createPayments } = require('./payments');
const { validateCustomer, validateEnquiry } = require('./validate');
const { rateLimit, sameOrigin, securityHeaders, safeEqual } = require('./security');
const adminRoutes = require('./admin');
const { buildKnowledge } = require('./knowledge');
const { createAssistant } = require('./assistant');

const ROOT = path.join(__dirname, '..');

function createApp(options = {}) {
  const env = options.env || process.env;
  const log = options.log || console;
  const seedDir = path.join(ROOT, 'data'); // catalogue and page content shipped with the site
  const dataDir = path.resolve(ROOT, options.dataDir || env.DATA_DIR || 'data'); // orders and enquiries
  // On Vercel the public address is known without setting SITE_URL.
  const vercelUrl = env.VERCEL_PROJECT_PRODUCTION_URL ? 'https://' + env.VERCEL_PROJECT_PRODUCTION_URL : null;
  const siteUrl = String(env.SITE_URL || vercelUrl || 'http://localhost:' + (env.PORT || 3000)).replace(/\/+$/, '');

  const catalog = loadCatalog(seedDir);
  const settings = catalog.settings;
  const storage = options.storage || createStorage(env, dataDir);
  const store = createOrderStore(storage, { prefix: settings.orderPrefix || 'DKC', firstNumber: settings.firstOrderNumber || 10001 });
  const phonepe = createPhonePe(env, options.fetchImpl);
  const paytm = createPaytm(env, options.fetchImpl);
  const gateways = { PAYTM: paytm, PHONEPE: phonepe };
  // New payments go to Paytm. PhonePe is used only while Paytm has no credentials.
  const gateway = phonepe.configured && !paytm.configured ? phonepe : paytm;
  const words = { gateway: gateway.label };
  const gatewayLabel = (id) => (gateways[id] ? gateways[id].label : id);
  const payments = createPayments({ store, gateways, active: gateway, siteUrl, log });
  const policies = {};
  for (const [slug, p] of Object.entries(content.policies)) policies[slug] = Object.assign({}, p, { html: fill(p.html, words) });
  const upiSettings = settings.upi && settings.upi.enabled && settings.upi.id ? settings.upi : null;
  // Without somewhere to save orders nobody can check out; the pages still work.
  const upi = storage.available ? upiSettings : null;
  const canPayOnline = storage.available && gateway.configured;

  const readContent = (name) => JSON.parse(fs.readFileSync(path.join(seedDir, 'content', name), 'utf8'));
  const certificates = readContent('certificates.json');
  const gallery = readContent('gallery.json');
  const sevaks = readContent('kisan-sevaks.json');

  // Website assistant: answers questions from the site's own content.
  const knowledge = buildKnowledge({
    catalog, content: Object.assign({}, content, { policies }), sevaks, certificates, business: config.business, settings, upi, gateway: gateway.label, onlineReady: canPayOnline,
    formatINR, formatPhone: config.formatPhone,
  });
  const assistant = createAssistant({
    env, fetchImpl: options.groqFetch || options.fetchImpl, knowledge, business: config.business, formatPhone: config.formatPhone, log,
  });

  const app = express();
  app.disable('x-powered-by');
  if (String(env.TRUST_PROXY || '1') !== '0') app.set('trust proxy', 1);
  app.engine('ejs', require('ejs').__express); // explicit, so bundlers include ejs
  app.set('view engine', 'ejs');
  app.set('views', path.join(ROOT, 'views'));

  let phonepeOrigins = [];
  try {
    if (!phonepe.production && env.PHONEPE_BASE_URL) phonepeOrigins = [new URL(phonepe.checkoutJs).origin];
  } catch (e) { phonepeOrigins = []; }
  app.use(securityHeaders({ gateway: gateway.id, phonepeOrigins, paytmOrigin: paytm.origin }));

  app.use(express.static(path.join(ROOT, 'public'), { maxAge: env.NODE_ENV === 'production' ? '7d' : 0, index: false }));
  app.use(express.json({ limit: '60kb' }));
  app.use(express.urlencoded({ extended: false, limit: '60kb' }));

  // ---------------------------------------------------------------- language
  // First visit with no language chosen yet: pick the state's language from
  // Vercel's location headers (Karnataka -> Kannada, West Bengal -> Bengali, ...).
  // The choice is remembered in a "lang" cookie, so picking English from the
  // menu sticks and nobody is redirected twice.
  const STATE_LANG = {
    KA: 'kn', WB: 'bn', TR: 'bn', TN: 'ta', PY: 'ta', MH: 'mr', GJ: 'gu',
    AP: 'te', TG: 'te', TS: 'te', KL: 'ml', LD: 'ml',
    UP: 'hi', BR: 'hi', MP: 'hi', RJ: 'hi', HR: 'hi', DL: 'hi', UT: 'hi', UK: 'hi', HP: 'hi', JH: 'hi', CT: 'hi', CG: 'hi', CH: 'hi',
  };
  const NO_GEO = /^\/(admin|api|paytm|phonepe|order|media|js|css|img|robots\.txt|sitemap)/;
  const readCookie = (req, name) => {
    const m = new RegExp('(?:^|;\\s*)' + name + '=([^;]*)').exec(req.headers.cookie || '');
    return m ? decodeURIComponent(m[1]) : null;
  };
  app.use((req, res, next) => {
    if (req.method !== 'GET' || LANG_PREFIX.test(req.url) || NO_GEO.test(req.path)) return next();
    if (readCookie(req, 'lang')) return next();
    if (/bot|crawl|spider|slurp|preview|facebookexternalhit|whatsapp/i.test(req.headers['user-agent'] || '')) return next();
    if (!/text\/html/.test(req.headers.accept || '')) return next();
    if ((req.headers['x-vercel-ip-country'] || '').toUpperCase() !== 'IN') return next();
    const code = STATE_LANG[(req.headers['x-vercel-ip-country-region'] || '').toUpperCase()];
    if (!code || !isLang(code)) return next();
    res.cookie('lang', code, { maxAge: 365 * 24 * 3600 * 1000, sameSite: 'lax', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', path: '/' });
    res.set('Vary', 'Cookie');
    res.redirect(302, '/' + code + (req.url === '/' ? '' : req.url));
  });

  // /hi/..., /mr/..., /gu/..., /bn/..., /ta/..., /kn/..., /te/..., /ml/... serve the same pages
  // with the interface in that language.
  app.use((req, res, next) => {
    let lang = 'en';
    const m = LANG_PREFIX.exec(req.url);
    if (m) {
      lang = m[1];
      req.url = req.url.slice(m[0].length) || '/';
      if (req.url[0] !== '/') req.url = '/' + req.url;
    }
    req.lang = lang;
    if (req.method === 'GET' && !NO_GEO.test(req.url) && readCookie(req, 'lang') !== lang && /text\/html/.test(req.headers.accept || '')) {
      res.cookie('lang', lang, { maxAge: 365 * 24 * 3600 * 1000, sameSite: 'lax', secure: req.secure || req.headers['x-forwarded-proto'] === 'https', path: '/' });
    }
    const t = translator(lang, words);
    const withLang = (code, p) => (code === 'en' ? p : (p === '/' ? '/' + code : '/' + code + p));
    const url = (p) => withLang(lang, p);
    const wa = (text, number) => 'https://wa.me/' + (number || config.business.whatsapp) + (text ? '?text=' + encodeURIComponent(text) : '');
    Object.assign(res.locals, {
      lang, t, url, wa, money: formatINR, business: config.business, nav: config.nav, footerLinks: config.footerLinks,
      formatPhone: config.formatPhone, splitTitle, currentPath: req.path, siteUrl,
      langLinks: LANGS.map((l) => ({ code: l.code, name: l.name, href: withLang(l.code, req.path), current: l.code === lang })),
      langName: LANGS.find((l) => l.code === lang).name,
      gatewayName: gateway.label, gatewayLabel,
      assistantReady: assistant.configured,
      clientData: { lang, base: lang === 'en' ? '' : '/' + lang, strings: clientStrings(lang, words), maxQty: catalog.maxQty },
      pageData: null, metaDescription: null, ogImage: null, noindex: false, year: new Date().getFullYear(),
    });
    next();
  });

  // Product titles mix English and Hindi ("TRICHO ट्राइको DKC®"); cards show them on two lines.
  function splitTitle(full) {
    // A trailing "(Mass Multiplication)" tag stays with the English name.
    const mm = / *\(Mass Multiplication\)\s*$/i.test(full);
    const title = full.replace(/ *\(Mass Multiplication\)\s*$/i, '');
    // Devanagari or Bengali runs; a number joins the run only when Indic text follows it ("1 लीटर", not "500ML").
    const re = /[\u0900-\u09FF](?:[\u0900-\u09FF\s()\u2013\-]|[0-9]+(?=\s*[\u0900-\u09FF]))*/g;
    const hi = (title.match(re) || []).join(' ').replace(/\s+/g, ' ').replace(/[\s\u2013\-]+$/, '').trim();
    let en = title.replace(re, ' ').replace(/\s+/g, ' ').trim();
    en = en.replace(/(\s*\/)+$/, '').replace(/(\S*?(DKC)?®)\s+(DKC)?®$/, '$1').trim();
    en = en || title;
    return { en: mm ? en + ' (Mass Multiplication)' : en, hi, mm };
  }

  const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
  const page = (view, locals) => (req, res) => res.render(view, typeof locals === 'function' ? locals(req, res) : locals || {});

  // ------------------------------------------------------------------- pages
  app.get('/', page('home', () => ({
    title: null, featured: catalog.featured(), founder: content.founder,
    priceList: catalog.products.filter((p) => p.pricePaise < 200000).slice(0, 14),
    homeVideos: content.videos.home.map((id) => content.videos.products.find((v) => v.id === id)).filter(Boolean),
    metaDescription: 'Original organic farming mother cultures by Dr. Krishan Chandra: OWDC waste decomposer, NPK, VAM, Tricho, Kachra Mitra and more. Order online with secure ' + gateway.label + ' payment.',
  })));

  app.get('/shop', page('shop', () => ({
    title: 'Shop', products: catalog.products, collections: catalog.collections,
    metaDescription: "Dr. Krishan Chandra's eco-friendly agricultural mother cultures for 100% organic farming. Buy online with secure payment.",
  })));

  app.get('/product/:slug', (req, res, next) => {
    const p = catalog.get(req.params.slug);
    if (!p) return next();
    const related = catalog.products.filter((x) => x.slug !== p.slug).slice(0, 4);
    res.render('product', {
      title: p.title, product: p, related, metaDescription: p.summary, ogImage: p.images[0] ? p.images[0].src : null,
      pageData: { slug: p.slug },
    });
  });

  app.get('/cart', page('cart', () => ({ title: 'Cart', noindex: true, suggest: catalog.featured().slice(0, 4) })));

  app.get('/checkout', page('checkout', () => ({
    title: 'Checkout', noindex: true, states: config.INDIAN_STATES,
    onlineReady: canPayOnline, onlineTest: !gateway.production, gatewayId: gateway.id, upiReady: Boolean(upi),
    shippingNote: settings.shipping || {},
    pageData: { checkoutJs: canPayOnline ? gateway.checkoutJs || null : null },
  })));

  app.get('/about-us', page('about', { title: 'About Us', founder: content.founder }));
  app.get('/key-contributions', page('key-contributions', { title: 'Key Contributions', kc: content.keyContributions, founder: content.founder, gallery }));
  app.get('/kachra-mitra-dkc', page('kachra-mitra', (req) => ({
    title: 'Kachra Mitra-DKC', km: content.kachraMitra, kmProducts: content.kachraMitra.products.map(catalog.get).filter(Boolean),
    metaDescription: 'Kachra Mitra DKC, an eco-friendly waste decomposition solution for organic composting and effective environmental waste management.',
  })));
  app.get('/our-kisan-sevaks', page('kisan-sevaks', { title: 'Our Kisan Sevaks', sevaks }));
  app.get('/product-videos', page('videos', { title: 'Product Videos', videos: content.videos }));
  app.get('/certificates', page('certificates', { title: 'Certificates', certificates }));
  app.get('/contact-us', page('contact', (req) => ({ title: 'Contact Us', sent: req.query.sent === '1', formError: false, values: {} })));

  for (const slug of Object.keys(policies)) {
    app.get('/' + slug, page('policy', { title: policies[slug].title, policy: policies[slug], policies }));
  }

  const formLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 8 });
  app.post('/contact-us', sameOrigin, formLimiter, wrap(async (req, res) => {
    // "website" is a hidden field real visitors never fill in.
    if (req.body && req.body.website) return res.redirect(303, res.locals.url('/contact-us') + '?sent=1');
    const v = validateEnquiry(req.body);
    if (v.error) return res.status(400).render('contact', { title: 'Contact Us', sent: false, formError: true, values: v.values });
    await appendEnquiry(storage, Object.assign({ at: new Date().toISOString(), ip: req.ip }, v.enquiry));
    res.redirect(303, res.locals.url('/contact-us') + '?sent=1');
  }));

  // --------------------------------------------------------------- store API
  const apiLimiter = rateLimit({ windowMs: 60 * 1000, max: 90 });
  const checkoutLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 12 });

  app.post('/api/quote', apiLimiter, (req, res) => {
    const q = catalog.quote(req.body && req.body.items);
    if (q.error) return res.status(400).json(q);
    const sh = settings.shipping || {};
    const lang = isLang(req.body.lang) ? req.body.lang : 'en';
    const local = translator(lang)('shipping.note');
    const note = lang === 'hi' ? sh.noteHi : (lang !== 'en' && local !== 'shipping.note' ? local : sh.note);
    res.json(Object.assign(q, { shippingNote: note || sh.note }));
  });

  app.post('/api/checkout', sameOrigin, checkoutLimiter, wrap(async (req, res) => {
    const body = req.body || {};
    const q = catalog.quote(body.items);
    if (q.error) return res.status(400).json(q);
    const v = validateCustomer(body.customer);
    if (v.errors) return res.status(400).json({ error: 'INVALID_CUSTOMER', fields: v.errors });
    const method = body.method === 'UPI_QR' ? 'UPI_QR' : gateway.id;
    if (!storage.available) return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
    if (method !== 'UPI_QR' && !gateway.configured) return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
    if (method === 'UPI_QR' && !upi) return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
    if (q.totalPaise < 100) return res.status(400).json({ error: 'AMOUNT_TOO_SMALL' });

    const order = await store.create({
      status: 'PENDING_PAYMENT', paymentMethod: method, lang: isLang(body.lang) ? body.lang : 'en',
      customer: v.customer,
      items: q.lines.map((l) => ({ slug: l.slug, title: l.title, qty: l.qty, unitPaise: l.unitPaise, linePaise: l.linePaise })),
      subtotalPaise: q.subtotalPaise, shippingPaise: q.shippingPaise, totalPaise: q.totalPaise,
      attempts: [],
    });
    const statusUrl = '/order/' + order.id + '?k=' + order.token;
    if (method === 'UPI_QR') return res.json({ orderId: order.id, statusUrl, method });
    try {
      const attempt = await payments.startAttempt(order.id);
      res.json({ orderId: order.id, statusUrl, method, payPageUrl: attempt.payPageUrl, payForm: attempt.payForm });
    } catch (e) {
      log.error('[checkout] ' + order.id + ': ' + e.message, e.details || '');
      res.status(502).json({ error: 'PAYMENT_START_FAILED', orderId: order.id, statusUrl });
    }
  }));

  // ------------------------------------------------------- website assistant
  const assistantLimiter = rateLimit({ windowMs: 10 * 60 * 1000, max: 20 });
  app.post('/api/assistant', sameOrigin, assistantLimiter, wrap(async (req, res) => {
    if (!assistant.configured) return res.status(503).json({ error: 'ASSISTANT_UNAVAILABLE' });
    const body = req.body || {};
    const message = typeof body.message === 'string' ? body.message.trim() : '';
    if (!message || message.length > 600) return res.status(400).json({ error: 'BAD_MESSAGE' });
    res.set('Cache-Control', 'no-store');
    try {
      const out = await assistant.answer({ message, history: body.history, lang: isLang(body.lang) ? body.lang : 'en' });
      res.json({ answer: out.answer, sources: out.sources });
    } catch (e) {
      if (e.code === 'BUSY') return res.status(429).json({ error: 'ASSISTANT_BUSY' });
      log.warn('[assistant] ' + e.message); // never the customer's words
      res.status(502).json({ error: 'ASSISTANT_FAILED' });
    }
  }));

  // Loads an order only when the caller holds its secret link token.
  async function orderFromRequest(req) {
    const o = await store.get(req.params.id);
    const k = String(req.query.k || (req.body && req.body.k) || '');
    if (!o || !k || !safeEqual(k, o.token)) return null;
    return o;
  }

  function publicOrder(o, state) {
    return {
      id: o.id, state, status: o.status, totalPaise: o.totalPaise, total: formatINR(o.totalPaise),
      paid: o.paid ? { method: o.paid.method, transactionId: o.paid.transactionId || null, mode: o.paid.mode || null, at: o.paid.at } : null,
      fulfilment: o.fulfilment || null, tracking: o.tracking || null,
    };
  }

  app.get('/order/:id', wrap(async (req, res, next) => {
    let o = await orderFromRequest(req);
    if (!o) return next();
    try { o = (await payments.refreshOrder(o.id)) || o; } catch (e) { log.warn('[order] refresh failed: ' + e.message); }
    const state = payments.displayState(o, { userCancelled: req.query.c === '1' });
    res.set('Cache-Control', 'no-store');
    res.render('order', {
      title: 'Order ' + o.id, noindex: true, order: o, state,
      onlineReady: canPayOnline, onlineTest: !gateway.production, upi, upiPayLink: upi ? upiLink(upi, o) : null,
      upiSubmitted: Boolean(o.upi && o.upi.utr), utrError: req.query.utr === 'bad',
      imageFor: (slug) => { const p = catalog.get(slug); return p && p.images[0] ? p.images[0].thumb : null; },
      pageData: { orderId: o.id, k: o.token, state, checkoutJs: canPayOnline ? gateway.checkoutJs || null : null },
    });
  }));

  app.get('/api/order/:id/status', apiLimiter, wrap(async (req, res) => {
    let o = await orderFromRequest(req);
    if (!o) return res.status(404).json({ error: 'NOT_FOUND' });
    try { o = (await payments.refreshOrder(o.id)) || o; } catch (e) { log.warn('[order] refresh failed: ' + e.message); }
    res.set('Cache-Control', 'no-store');
    res.json(publicOrder(o, payments.displayState(o, { userCancelled: req.query.c === '1' })));
  }));

  // "Pay now" on the order page: a fresh payment attempt for the same order.
  app.post('/api/order/:id/pay', sameOrigin, checkoutLimiter, wrap(async (req, res) => {
    let o = await orderFromRequest(req);
    if (!o) return res.status(404).json({ error: 'NOT_FOUND' });
    if (!gateway.configured) return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
    try {
      o = (await payments.refreshOrder(o.id)) || o; // never open a second payment for an order that just got paid
      if (o.status !== 'PENDING_PAYMENT') return res.status(409).json({ error: 'ORDER_NOT_PAYABLE', status: o.status });
      const attempt = await payments.startAttempt(o.id);
      res.json({ payPageUrl: attempt.payPageUrl, payForm: attempt.payForm });
    } catch (e) {
      log.error('[pay] ' + o.id + ': ' + e.message, e.details || '');
      res.status(502).json({ error: 'PAYMENT_START_FAILED' });
    }
  }));

  // UPI QR for this order, with the amount and order number filled in.
  app.get('/order/:id/upi-qr.svg', wrap(async (req, res, next) => {
    const o = await orderFromRequest(req);
    if (!o || !upi) return next();
    const link = upiLink(upi, o);
    const svg = await QRCode.toString(link, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' });
    res.set('Cache-Control', 'no-store').type('image/svg+xml').send(svg);
  }));

  // Customer tells us the UPI reference (UTR) after paying by QR. An admin still verifies it.
  app.post('/order/:id/upi-utr', sameOrigin, formLimiter, wrap(async (req, res, next) => {
    const o = await orderFromRequest(req);
    if (!o || !upi) return next();
    const back = res.locals.url('/order/' + o.id) + '?k=' + o.token;
    const utr = String((req.body && req.body.utr) || '').replace(/\s+/g, '');
    if (!/^[A-Za-z0-9]{8,22}$/.test(utr)) return res.redirect(303, back + '&utr=bad');
    if (o.status === 'PENDING_PAYMENT') {
      await store.update(o.id, (x) => {
        x.paymentMethod = 'UPI_QR';
        x.upi = { utr, submittedAt: new Date().toISOString() };
      });
    }
    res.redirect(303, back);
  }));

  // PhonePe server-to-server notification. The body only tells us which order
  // to look at; the result always comes from the Order Status API.
  app.post('/phonepe/webhook', wrap(async (req, res) => {
    if (!phonepe.webhookAuthorised(req.get('authorization'))) return res.status(401).json({ error: 'UNAUTHORISED' });
    const moid = req.body && req.body.payload && (req.body.payload.merchantOrderId || req.body.payload.originalMerchantOrderId);
    const ref = store.idFromMerchantOrderId(moid);
    if (ref) {
      try { await payments.refreshOrder(ref.orderId, { only: String(moid) }); } catch (e) { log.warn('[webhook] ' + e.message); }
    }
    res.json({ ok: true });
  }));

  // Paytm sends the customer's browser back here with a form post. What it says is
  // not trusted: the result comes from the Transaction Status API.
  app.all('/order/:id/paytm-return', apiLimiter, wrap(async (req, res, next) => {
    let o = await orderFromRequest(req);
    if (!o) return next();
    const last = (o.attempts || []).filter((a) => a.gateway === 'PAYTM').pop();
    const moid = String((req.body && req.body.ORDERID) || (last && last.merchantOrderId) || '');
    try { o = (await payments.refreshOrder(o.id, { only: moid })) || o; } catch (e) { log.warn('[paytm-return] ' + e.message); }
    // Backed out or declined: show the pay options straight away instead of "waiting".
    const gaveUp = o.status !== 'PAID' && req.body && req.body.STATUS === 'TXN_FAILURE';
    const prefix = isLang(o.lang) && o.lang !== 'en' ? '/' + o.lang : '';
    res.redirect(303, prefix + '/order/' + o.id + '?k=' + o.token + (gaveUp ? '&c=1' : ''));
  }));

  // Paytm server-to-server notification, signed with the merchant key. As with
  // PhonePe, it only tells us which order to look at.
  app.post('/paytm/webhook', wrap(async (req, res) => {
    if (!paytm.webhookAuthorised(req.body)) return res.status(401).json({ error: 'UNAUTHORISED' });
    const ref = store.idFromMerchantOrderId(req.body.ORDERID);
    if (ref) {
      try { await payments.refreshOrder(ref.orderId, { only: req.body.ORDERID }); } catch (e) { log.warn('[webhook] ' + e.message); }
    }
    res.json({ ok: true });
  }));

  // Daily safety net on hosts that cannot keep a timer running (Vercel Cron).
  // Vercel sends "Authorization: Bearer <CRON_SECRET>" when that variable is set.
  app.get('/api/cron/reconcile', wrap(async (req, res) => {
    const secret = env.CRON_SECRET;
    if (!secret) return res.status(503).json({ error: 'CRON_SECRET_NOT_SET' });
    if (!safeEqual(String(req.get('authorization') || ''), 'Bearer ' + secret)) return res.status(401).json({ error: 'UNAUTHORISED' });
    res.json({ ok: true, checked: await payments.reconcile() });
  }));

  app.get('/healthz', (req, res) => res.json({
    ok: true, gateway: canPayOnline ? gateway.id : null,
    paytm: paytm.configured ? (paytm.production ? 'production' : 'staging') : 'not-configured',
    phonepe: phonepe.configured ? (phonepe.production ? 'production' : 'sandbox') : 'not-configured',
    webhook: gateway.id === 'PAYTM' ? paytm.configured : phonepe.webhookConfigured, upiQr: Boolean(upi), products: catalog.products.length, storage: storage.kind,
    assistant: assistant.configured,
  }));

  app.get('/robots.txt', (req, res) => res.type('text/plain').send(
    'User-agent: *\nDisallow: /admin\nDisallow: /cart\nDisallow: /checkout\nDisallow: /order/\nDisallow: /api/\nSitemap: ' + siteUrl + '/sitemap.xml\n'));

  app.get('/sitemap.xml', (req, res) => {
    const paths = ['/', '/shop'].concat(config.nav.map((n) => n.path).filter((p) => p !== '/' && p !== '/shop'),
      config.footerLinks.map((n) => n.path), catalog.products.map((p) => '/product/' + p.slug));
    const urls = paths.map((p) => '<url><loc>' + siteUrl + p + '</loc></url>').join('');
    res.type('application/xml').send('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + urls + '</urlset>');
  });

  // ------------------------------------------------------------------- admin
  app.use('/admin', adminRoutes({ env, store, storage, payments, gateway, phonepe, gatewayLabel, catalog, upi }));

  // ------------------------------------------- old addresses keep working
  const moved = {
    '/new-products': '/shop', '/farmer-services': '/our-kisan-sevaks', '/shop-now': '/shop',
    '/kachra-mitra-dkc-': '/kachra-mitra-dkc', '/home': '/',
  };
  app.get('*', (req, res, next) => {
    const p = decodeURIComponent(req.path).replace(/\/+$/, '') || '/';
    if (moved[p]) return res.redirect(301, res.locals.url(moved[p]));
    if (p.toLowerCase().startsWith('/shop-now')) return res.redirect(301, res.locals.url('/shop'));
    const legacy = catalog.findLegacy(p.slice(1));
    if (legacy) return res.redirect(301, res.locals.url('/product/' + legacy.slug));
    next();
  });

  app.use((req, res) => {
    if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'NOT_FOUND' });
    res.status(404).render('not-found', { title: 'Page not found', noindex: true });
  });

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') return res.status(400).json({ error: 'BAD_JSON' });
    if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'TOO_LARGE' });
    if (err && err.code === 'STORAGE_UNAVAILABLE') {
      if (req.path.startsWith('/api/')) return res.status(503).json({ error: 'PAYMENT_UNAVAILABLE' });
      return res.status(503).render('not-found', { title: 'Something went wrong', noindex: true, serverError: true });
    }
    log.error('[error] ' + req.method + ' ' + req.originalUrl + ': ' + (err && err.stack ? err.stack : err));
    if (req.path.startsWith('/api/') || /^\/(phonepe|paytm)\//.test(req.path)) return res.status(500).json({ error: 'SERVER_ERROR' });
    res.status(500).render('not-found', { title: 'Something went wrong', noindex: true, serverError: true });
  });

  app.locals.services = { catalog, store, storage, phonepe, paytm, gateway, payments, upi, dataDir, knowledge, assistant };
  return app;
}

function upiLink(upi, order) {
  const params = [
    'pa=' + encodeURIComponent(upi.id).replace(/%40/g, '@'),
    'pn=' + encodeURIComponent(upi.payeeName || ''),
    'am=' + (order.totalPaise / 100).toFixed(2),
    'cu=INR',
    'tn=' + encodeURIComponent('Order ' + order.id),
  ];
  return 'upi://pay?' + params.join('&');
}

module.exports = { createApp, upiLink };
