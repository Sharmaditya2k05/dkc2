'use strict';
// Entry point.
//  - `node server.js`, PM2, cPanel / Passenger: listens on PORT and keeps a
//    five-minute payment recheck running.
//  - Vercel: the exported app is run as a function; the recheck is a daily
//    cron (see vercel.json) because nothing stays running between requests.
const path = require('path');
const fs = require('fs');
require('express'); // Vercel recognises the entry file by this import
require('dotenv').config({ path: path.join(__dirname, '.env') });
const { createApp } = require('./src/app');

// Templates and catalogue files are read from disk at runtime. Naming the
// folders here lets Vercel's file tracing include them in the function.
const bundled = [
  path.join(__dirname, 'views'),
  path.join(__dirname, 'views', 'partials'),
  path.join(__dirname, 'views', 'admin'),
  path.join(__dirname, 'data'),
  path.join(__dirname, 'data', 'content'),
];
for (const dir of bundled) {
  if (!fs.existsSync(dir)) console.warn('Missing folder: ' + dir);
}

const app = createApp();

if (require.main === module) {
  const port = Number(process.env.PORT) || 3000;
  const { payments, phonepe, upi, storage } = app.locals.services;

  const server = app.listen(port, () => {
    const mode = phonepe.configured ? (phonepe.production ? 'PhonePe LIVE' : 'PhonePe test mode') : 'PhonePe not configured';
    console.log('DKC&P site listening on port ' + port + ' (' + mode + (upi ? ', UPI QR on' : '') + ', orders in ' + storage.kind + ')');
    if (!process.env.ADMIN_PASSWORD) console.log('Admin area is locked until ADMIN_PASSWORD is set in .env');
  });

  // Safety net for payments whose customer never came back to the site.
  const timer = setInterval(() => {
    payments.reconcile().catch((e) => console.warn('[reconcile] ' + e.message));
  }, 5 * 60 * 1000);
  timer.unref();

  const shutdown = () => {
    clearInterval(timer);
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 5000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

module.exports = app;
