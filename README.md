# DKC&P Eco Formulations website (Node.js)

One Node.js site that replaces both existing sites:

* **drkrishanchandra.com** (GoDaddy Website Builder): home, key contributions, Kachra Mitra, Kisan Sevaks, contact.
* **dkcpecoformulationspvtltd.com** (Hostinger Website Builder): shop, product pages, videos, certificates, about, policies.

It adds a real cart and checkout with two ways to pay:

1. **PhonePe Payment Gateway** (Standard Checkout v2). The PhonePe pay page opens on top of the checkout page, and the order is confirmed automatically.
2. **UPI QR** (`mab.037213000550243@axisbank`, Dr Krishan Chandra). The customer sees a QR with the order amount and order number filled in, enters the UPI reference, and your team confirms it in the admin area.

The old sites are not touched by anything here. Keep them live until this one is tested on its own address, then switch the domain.

## Run it on your computer

Needs Node.js 18 or newer.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

Open <http://localhost:3000>. Without PhonePe credentials the PhonePe option is hidden and UPI QR still works.

To try the PhonePe flow without real credentials, run the stand-in in a second terminal and add these three lines to `.env` (never on the live site):

```bash
npm run fake-phonepe
```

```
PHONEPE_BASE_URL=http://localhost:4100
PHONEPE_CLIENT_ID=local-fake
PHONEPE_CLIENT_SECRET=local-fake
```

Run the tests with:

```bash
npm test
```

## Settings (`.env`)

| Setting | Meaning |
| --- | --- |
| `SITE_URL` | Public address, for example `https://dkcpecoformulationspvtltd.com`. PhonePe sends customers back here, so it must be exact. |
| `PHONEPE_ENV` | `sandbox` for test mode, `production` for real payments. |
| `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_VERSION`, `PHONEPE_CLIENT_SECRET` | From the PhonePe Business dashboard, Developer Settings. Test mode and production have different values. |
| `PHONEPE_WEBHOOK_USERNAME`, `PHONEPE_WEBHOOK_PASSWORD` | The username and password you choose when you create the webhook in the PhonePe dashboard. |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Login for `/admin`. The admin area stays locked until a password is set. |
| `DATA_DIR` | Folder where orders and enquiries are saved. Default `./data`. Back it up. |
| `TRUST_PROXY` | Leave at `1` on normal hosting (the host's HTTPS proxy sits in front of the app). |

The client secret and admin password live only in `.env` on the server. They are never sent to the browser and `.env` is excluded from git.

## PhonePe setup

1. Sign in at <https://business.phonepe.com> and complete Payment Gateway onboarding for DKC&P Eco Formulations Pvt Ltd (PAN, GST, bank account, website address). PhonePe checks that the site shows contact details, terms, refund and shipping policies; these pages are already in the footer.
2. **Developer Settings**: switch **Test Mode** on and copy the Client ID, Client Version and Client Secret into `.env` with `PHONEPE_ENV=sandbox`.
3. **Developer Settings, Webhook, Create Webhook**: URL `https://YOUR-DOMAIN/phonepe/webhook`, choose a username and password, tick `checkout.order.completed` and `checkout.order.failed`. Put the same username and password in `.env`.
4. Restart the site. `/healthz` should show `"phonepe":"sandbox"` and `"webhook":true`. Place a test order and pay with PhonePe's test instruments.
5. When PhonePe activates the live account: switch Test Mode off, copy the **production** credentials, create the webhook again in production mode, set `PHONEPE_ENV=production`, restart, and make one small real payment to confirm.

How payment confirmation works:

* The site creates the payment on the server, with the amount taken from the catalogue (never from the browser).
* After the customer pays, and again when PhonePe calls the webhook, the site asks PhonePe's Order Status API directly. An order is marked paid only when PhonePe reports `COMPLETED` for the full order amount.
* A background check every five minutes covers customers who close the browser early. The admin order page also has a **Recheck with PhonePe** button.
* A payment for the wrong amount, or a second payment on the same order, is flagged in the admin area instead of being silently accepted.

## UPI QR payments

Set in `data/settings.json` under `upi`. The QR shown on the order page contains the UPI ID, payee name, exact amount and the order number as the note.

These payments are not verified automatically. The customer's UPI reference appears in the admin area under **UPI payments to verify**. Check the bank or UPI app for that amount, then press **Mark as paid** on the order.

To turn UPI QR off, set `"enabled": false`.

## Admin area

`https://YOUR-DOMAIN/admin` (browser asks for the admin username and password).

* Orders with payment and delivery status, filters and a CSV download.
* Order page: customer details with call and WhatsApp links, PhonePe attempts, recheck, confirm UPI payment, delivery status and tracking number (shown to the customer on their order page), cancel unpaid order.
* Enquiries from the contact form.

Refunds are made in the PhonePe Business dashboard; the site does not issue refunds.

## Changing content

| What | Where |
| --- | --- |
| Products, prices, descriptions | `data/products.json` (`pricePaise` is the price in paise: 68000 = ₹680). Set `"available": false` to stop selling an item. |
| Product photos | `public/media/products/` |
| Delivery charge, UPI details, featured products, order number prefix | `data/settings.json` |
| Phone numbers, address, GST, WhatsApp number, menu | `src/config.js` |
| About, key contributions, Kachra Mitra, videos, policies | `src/content.js` |
| Kisan Sevaks, certificates, photo gallery | `data/content/*.json` and `public/media/` |
| English and Hindi interface text | `src/i18n.js` |
| Page layout | `views/*.ejs`, styles in `public/css/site.css` |

Restart the site after changing files in `data/` or `src/`.

**Delivery charge.** `shipping.flatPaise` is `0` because the old store did not publish a fixed charge. Set a flat amount in paise, and optionally `freeAbovePaise`, if delivery should be charged online.

Every page is also available with a Hindi interface under `/hi` (for example `/hi/shop`).

## Putting it online

The site needs hosting that can run a Node.js application and keep files on disk. **GoDaddy Website Builder and Hostinger Website Builder cannot run it**; those products only host their own builder pages. Options:

**A. GoDaddy or Hostinger hosting with cPanel / hPanel "Node.js app" support**

1. Upload the project folder without `node_modules` (File Manager or git).
2. In the panel open **Setup Node.js App** (GoDaddy cPanel) or **Node.js** (Hostinger hPanel) and create an application: Node 18 or newer, application root = the uploaded folder, startup file = `server.js`.
3. Run **NPM Install** from the panel.
4. Add the `.env` values as environment variables in the panel, or create `.env` in the application root.
5. Turn on the free SSL certificate for the domain, then restart the application.

Not every shared plan includes Node.js. If the panel has no Node.js option, use option B or C.

**B. A VPS (GoDaddy VPS, Hostinger VPS, DigitalOcean, and so on)**

```bash
npm ci --omit=dev
```

```bash
npm install -g pm2
```

```bash
pm2 start server.js --name dkcp-site
```

```bash
pm2 save
```

Put Nginx or Caddy in front for HTTPS and proxy to port 3000.

**C. A Node platform (Render, Railway and similar)**

Start command `npm start`. Attach a persistent disk and point `DATA_DIR` at it, otherwise orders are lost on every redeploy.

### Switching over without downtime

1. Deploy to a temporary address first, for example `new.dkcpecoformulationspvtltd.com`, with `SITE_URL` set to that address.
2. Test in PhonePe test mode, then make one real payment in production mode.
3. Set `SITE_URL` to the final domain, update the webhook URL in the PhonePe dashboard, and only then point the domain's DNS (A record) at the new host. The old builder sites keep working until DNS changes.
4. To serve both domains from this site, point both at the same host and redirect one to the other at the host level.

Old addresses keep working: product links from the Hostinger store (`/tricho-dkc-`), `/new-products`, `/shop-now…` and `/farmer-services` redirect to the new pages.

## What was carried over, and what was not

* 19 products with prices, descriptions, photos and videos from the Hostinger store. The "PAYMENT DETAILS" placeholder product was left out because the checkout replaces it.
* Kisan Sevaks, certificates, photo gallery, Kachra Mitra, key contributions, about, contact and the four policy pages.
* One sentence was added to the Privacy Policy saying that payments are processed by PhonePe and that card and UPI details are not stored by the business. Please have the policies reviewed before going live.
* The "All product mixing" video on the old Product Videos page could not be identified and is not included. Add its YouTube id to `videos.products` in `src/content.js`.
* The site does not send emails or SMS. Customers see the result on their order page and can share it on WhatsApp; your team sees orders in `/admin`.

## Project layout

```
server.js            entry point
src/app.js           routes: pages, cart and checkout API, order page, webhook
src/phonepe.js       PhonePe API client (token, create payment, order status, webhook check)
src/payments.js      rules for when an order becomes paid
src/orders.js        order storage (one JSON file per order in data/orders)
src/admin.js         admin area
src/catalog.js       products, prices, cart totals
views/               page templates (EJS)
public/              styles, browser scripts, images
data/                products, settings, page content; orders and enquiries at runtime
tools/fake-phonepe.js  local stand-in for PhonePe, for development only
test/                automated tests
```
