'use strict';
// Entry point. Works with `node server.js`, PM2, and hosting panels that
// start a "Node.js application" from a startup file (cPanel / Passenger).
require('dotenv').config({ path: require('path').join(__dirname, '.env') });
const { createApp } = require('./src/app');

const app = createApp();
const port = Number(process.env.PORT) || 3000;
const { payments, phonepe, upi } = app.locals.services;

const server = app.listen(port, () => {
  const mode = phonepe.configured ? (phonepe.production ? 'PhonePe LIVE' : 'PhonePe test mode') : 'PhonePe not configured';
  console.log('DKC&P site listening on port ' + port + ' (' + mode + (upi ? ', UPI QR on' : '') + ')');
  if (!process.env.ADMIN_PASSWORD) console.log('Admin area is locked until ADMIN_PASSWORD is set in .env');
});

// Safety net for payments whose customer never came back to the site.
const timer = setInterval(() => {
  payments.reconcile().catch((e) => console.warn('[reconcile] ' + e.message));
}, 5 * 60 * 1000);
timer.unref();

function shutdown() {
  clearInterval(timer);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

module.exports = app;
