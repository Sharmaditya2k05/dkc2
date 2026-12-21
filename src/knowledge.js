'use strict';

// The website assistant's knowledge: everything the site itself says
// (products, how to use them, prices, payment, delivery, policies, Kisan
// Sevaks, the founder), cut into small passages with a keyword search (BM25)
// over them. Built once at start-up from the same files the pages use, so the
// assistant can never know more, or something different, than the site shows.

const STOP = new Set(('a an the and or of to in on for with is are was were be been by it its this that these those as at from ' +
  'how what when where which who why do does did can i my me we you your our us not no yes will would should could have has had ' +
  'there here about into than then them they he she his her if so but also any all per up out more most very please tell want ' +
  'need know get give some such may much many').split(' '));

// Words customers use for the same thing. Applied to the question only.
const SYNONYMS = {
  rice: ['paddy'], paddy: ['rice'], dhan: ['paddy'],
  cost: ['price'], rate: ['price'], prices: ['price'], kimat: ['price'],
  shipping: ['delivery'], delivery: ['shipping'], courier: ['shipping', 'delivery'], dispatch: ['shipping'],
  return: ['refund'], returns: ['refund'], cancel: ['refund'],
  dose: ['dosage'], dosage: ['dose'], quantity: ['dose', 'dosage'],
  pay: ['payment'], payment: ['pay'], fungus: ['fungal', 'fungi'], fungal: ['fungus'],
  compost: ['composting', 'decomposer'], waste: ['kachra'], kachra: ['waste'],
  dealer: ['sevak'], distributor: ['sevak'], seller: ['sevak'],
  phone: ['call', 'contact'], number: ['contact'], address: ['contact'],
};

function stem(w) {
  if (!/^[a-z]+$/.test(w) || w.length < 4) return w;
  if (w.endsWith('ies')) return w.slice(0, -3) + 'y';
  if (w.endsWith('s') && !/(ss|us|is)$/.test(w)) return w.slice(0, -1);
  return w;
}

function tokenize(text) {
  const words = String(text || '').toLowerCase().normalize('NFKC').match(/[\p{L}\p{M}\p{N}]+/gu) || [];
  const out = [];
  for (const w of words) {
    if (STOP.has(w)) continue;
    if (w.length < 2 && !/\d/.test(w)) continue;
    out.push(stem(w));
  }
  return out;
}

function htmlToText(html) {
  return String(html || '')
    .replace(/<li[^>]*>/gi, '- ')
    .replace(/<(br|\/p|\/li|\/h[1-6]|\/tr|\/div|\/ul|\/ol)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(Number(n)))
    .replace(/[ \t ]+/g, ' ').replace(/ *\n */g, '\n').replace(/\n{2,}/g, '\n').trim();
}

// Cuts text into passages of about `max` characters, on line and sentence ends.
function chunkText(text, max = 700) {
  const pieces = [];
  for (const line of String(text || '').split('\n')) {
    const l = line.trim();
    if (!l) continue;
    if (l.length <= max) { pieces.push(l); continue; }
    let cur = '';
    for (const sentence of l.split(/(?<=[.!?।])\s+/)) {
      if (cur && (cur + ' ' + sentence).length > max) { pieces.push(cur); cur = ''; }
      cur = cur ? cur + ' ' + sentence : sentence;
      while (cur.length > max * 1.5) { pieces.push(cur.slice(0, max)); cur = cur.slice(max); }
    }
    if (cur) pieces.push(cur);
  }
  const chunks = [];
  let cur = '';
  for (const p of pieces) {
    if (cur && (cur + '\n' + p).length > max) { chunks.push(cur); cur = ''; }
    cur = cur ? cur + '\n' + p : p;
  }
  if (cur) chunks.push(cur);
  return chunks;
}

function buildKnowledge({ catalog, content, sevaks, certificates, business, settings, upi, gateway, onlineReady, formatINR, formatPhone }) {
  const docs = []; // { title, url, text }
  const add = (title, url, text) => { if (text && String(text).trim()) docs.push({ title, url, text: String(text) }); };
  const phones = business.phones.map(formatPhone).join(', ');

  for (const p of catalog.products) {
    const head = p.title + '. Price: ' + formatINR(p.pricePaise) + ' including GST.' +
      (p.available ? '' : ' Currently unavailable.') + (p.subtitle ? ' ' + p.subtitle : '');
    add(p.title, '/product/' + p.slug, head + '\n' + htmlToText(p.descriptionHtml));
  }

  const sh = settings.shipping || {};
  const payLines = [
    'How to order on this website: 1. Choose your products and add them to the cart. 2. Go to checkout and enter your name, mobile number and delivery address. 3. Choose how to pay and place the order.',
    onlineReady
      ? 'Payment by ' + gateway + ' Payment Gateway: UPI, debit and credit cards and net banking are accepted. ' + gateway + ' payments are confirmed instantly and no screenshot is needed. Card numbers and UPI PIN are entered on ' + gateway + '\'s secure page and are never seen by the company.'
      : 'Online payment by ' + gateway + ' (UPI, cards, net banking) is being set up and is not available yet.',
    upi
      ? 'Payment by UPI QR code: after you place the order the order page shows a QR code with the amount and order number already filled in. Scan it in any UPI app (PhonePe, Google Pay, Paytm, BHIM). After paying, enter the UPI reference number (UTR, usually 12 digits) on the order page. The team checks UPI QR payments during working hours and confirms the order on the order page and on WhatsApp. UPI ID: ' + upi.id + '. Payee name: ' + (upi.payeeName || '') + '.'
      : '',
    'The website takes payment only by the methods above. For any other arrangement, or to order by phone or WhatsApp, contact the team: ' + phones + '.',
    'All prices on the website are in Indian Rupees and include GST. Keep the link of your order page to check payment and delivery status later. Order numbers look like ' + (settings.orderPrefix || 'DKC') + '10001.',
    'Delivery charges: ' + (sh.flatPaise ? 'a flat ' + formatINR(sh.flatPaise) + ' per order' + (sh.freeAbovePaise ? ', free above ' + formatINR(sh.freeAbovePaise) : '') + '.' : (sh.note || 'confirmed by the team before dispatch.')),
    'The assistant on the website cannot see orders or payments. For order status, payment problems or a deducted amount, call or WhatsApp with the order number.',
  ];
  add('How to order and pay', '/checkout', payLines.filter(Boolean).join('\n'));

  add('Contact DKC&P Eco Formulations', '/contact-us', [
    business.name + ' (' + business.founder + '). Address: ' + business.address + '.',
    'Phone and WhatsApp numbers: ' + phones + '. Landline: ' + business.landline + '. Main WhatsApp number for orders: ' + formatPhone(business.phones[0]) + '.',
    'Email: ' + business.email + '. GSTIN: ' + business.gst + '.',
    'There is also a contact form on the Contact Us page of the website.',
  ].join('\n'));

  add('About Dr. Krishan Chandra', '/about-us', [content.founder.background, content.founder.approach].concat(content.founder.contributions).join('\n'));
  add('Key contributions of Dr. Krishan Chandra', '/key-contributions',
    content.keyContributions.items.map((i) => i.h + ': ' + i.p).join('\n'));

  for (const k of [content.kachraMitra.en, content.kachraMitra.hi]) {
    add(k.title, '/kachra-mitra-dkc', [
      k.title + '. ' + k.sizes + '. ' + k.lead, k.intro,
      k.featuresTitle + ':', k.features.map((f) => '- ' + f[0] + ': ' + f[1]).join('\n'),
      k.howTitle + ':', k.how.map((h, i) => (i + 1) + '. ' + h).join('\n'),
      k.pricingTitle + ': ' + k.pricing.join(' '), k.closing,
    ].join('\n'));
  }

  for (const slug of Object.keys(content.policies)) {
    add(content.policies[slug].title, '/' + slug, htmlToText(content.policies[slug].html));
  }

  for (const s of (sevaks.sevaks || [])) {
    add('Kisan Sevak in ' + s.state + ': ' + s.name, '/our-kisan-sevaks', [
      'Kisan Sevak (authorised seller of DKC products) in ' + s.state + ': ' + s.name + (s.person ? ', ' + s.person : '') + '.',
      (s.lines || []).join(' '),
      s.covers ? 'Areas covered: ' + s.covers + '.' : '',
      s.languages ? 'Languages: ' + s.languages + '.' : '',
      'Phone: ' + (s.phones || []).map(formatPhone).join(', ') + '.' + (s.email ? ' Email: ' + s.email + '.' : ''),
    ].filter(Boolean).join('\n'));
  }
  const states = Array.from(new Set((sevaks.sevaks || []).map((s) => s.state)));
  if (states.length) {
    add('Our Kisan Sevaks', '/our-kisan-sevaks', 'Kisan Sevaks are authorised sellers from whom farmers can buy DKC products locally. There are Kisan Sevaks in: ' +
      states.join(', ') + '. Their names, addresses and phone numbers are on the Our Kisan Sevaks page.');
  }

  add('Certificates and registrations', '/certificates', 'Certificates shown on the website: ' +
    certificates.map((c) => c.title + (c.note ? ' (' + c.note + ')' : '')).join('; ') + '. GSTIN ' + business.gst + '.');
  add('Product videos', '/product-videos', 'The Product Videos page of the website shows how each main product is prepared and used, and has farmer testimonial videos.');

  // ---- index
  const chunks = [];
  for (const d of docs) {
    const titleTokens = tokenize(d.title);
    chunkText(d.text).forEach((text, i) => {
      const tf = new Map();
      const bump = (tok, n) => tf.set(tok, (tf.get(tok) || 0) + n);
      const body = tokenize(text);
      for (const tok of body) bump(tok, 1);
      for (const tok of titleTokens) bump(tok, 2); // a match on the title counts more
      chunks.push({ id: chunks.length, title: d.title, url: d.url, part: i, text, tf, len: body.length + titleTokens.length * 2 });
    });
  }
  const df = new Map();
  for (const c of chunks) for (const tok of c.tf.keys()) df.set(tok, (df.get(tok) || 0) + 1);
  const avgLen = chunks.reduce((n, c) => n + c.len, 0) / Math.max(1, chunks.length);
  const N = chunks.length;
  const idf = (tok) => {
    const n = df.get(tok) || 0;
    return n ? Math.log(1 + (N - n + 0.5) / (n + 0.5)) : 0;
  };
  const K1 = 1.4;
  const B = 0.6;

  // queries: strings, or { text, weight }. Returns the best passages, at most
  // `perDoc` from one page and `maxChars` characters in total.
  function search(queries, { limit = 5, maxChars = 3200, perDoc = 3 } = {}) {
    const scores = new Float64Array(N);
    for (const q of [].concat(queries || [])) {
      const text = typeof q === 'string' ? q : q && q.text;
      const weight = typeof q === 'string' ? 1 : (q && q.weight) || 1;
      const terms = new Set();
      for (const tok of tokenize(text)) {
        terms.add(tok);
        for (const syn of SYNONYMS[tok] || []) terms.add(stem(syn));
      }
      for (const tok of terms) {
        const w = idf(tok);
        if (!w) continue;
        for (const c of chunks) {
          const f = c.tf.get(tok);
          if (f) scores[c.id] += weight * w * (f * (K1 + 1)) / (f + K1 * (1 - B + B * c.len / avgLen));
        }
      }
    }
    const ranked = chunks.filter((c) => scores[c.id] > 0).sort((a, b) => scores[b.id] - scores[a.id]);
    if (!ranked.length) return [];
    const floor = scores[ranked[0].id] * 0.3;
    const out = [];
    const perUrl = new Map();
    const picked = []; // several listings of one product repeat much the same text
    const repeats = (c) => picked.some((p) => {
      let shared = 0;
      for (const tok of c.tf.keys()) if (p.tf.has(tok)) shared++;
      return shared / Math.min(c.tf.size, p.tf.size) > 0.7;
    });
    let used = 0;
    for (const c of ranked) {
      if (out.length >= limit || scores[c.id] < floor) break;
      const key = c.url + '|' + c.title;
      if ((perUrl.get(key) || 0) >= perDoc) continue;
      if (repeats(c)) continue;
      picked.push(c);
      if (out.length && used + c.text.length > maxChars) continue;
      perUrl.set(key, (perUrl.get(key) || 0) + 1);
      used += c.text.length;
      out.push({ title: c.title, url: c.url, text: c.text, score: scores[c.id] });
    }
    return out;
  }

  const priceList = catalog.products
    .map((p) => p.title + ': ' + formatINR(p.pricePaise) + (p.available ? '' : ' (currently unavailable)'))
    .join('\n');
  const productNames = catalog.products.map((p) => p.title);

  return { search, priceList, productNames, size: N, documents: docs.length };
}

module.exports = { buildKnowledge, tokenize, htmlToText, chunkText };
