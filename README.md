# DKC&P Eco Formulations website (Node.js)

One Node.js site that replaces both existing sites:

* **drkrishanchandra.com** (GoDaddy Website Builder): home, key contributions, Kachra Mitra, Kisan Sevaks, contact.
* **dkcpecoformulationspvtltd.com** (Hostinger Website Builder): shop, product pages, videos, certificates, about, policies.

It adds a real cart and checkout with two ways to pay:

1. **Paytm Payment Gateway**. The customer pays on Paytm's own page, comes back to the order page, and the order is confirmed automatically. (PhonePe is still supported and is used only while Paytm has no credentials.)
2. **UPI QR** (`mab.037213000550243@axisbank`, Dr Krishan Chandra). The customer sees a QR with the order amount and order number filled in, enters the UPI reference, and your team confirms it in the admin area.

The old sites are not touched by anything here. Keep them live until this one is tested on its own address, then switch the domain.

## Run it on your computer

Needs Node.js 20 or newer.

```bash
npm install
```

```bash
cp .env.example .env
```

```bash
npm start
```

Open <http://localhost:3000>. Without Paytm credentials online payment is hidden and UPI QR still works.

To try the Paytm flow without real credentials, run the stand-in in a second terminal and add these three lines to `.env` (never on the live site):

```bash
npm run fake-paytm
```

```
PAYTM_BASE_URL=http://localhost:4300
PAYTM_MID=FAKEMID
PAYTM_MERCHANT_KEY="fake-key-16chars"
```

The same can be done for PhonePe, with the Paytm lines left empty:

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
| `SITE_URL` | Public address, for example `https://dkcpecoformulationspvtltd.com`. The payment gateway sends customers back here, so it must be exact. |
| `PAYTM_ENV` | `staging` for test mode, `production` for real payments. |
| `PAYTM_MID`, `PAYTM_MERCHANT_KEY` | From the Paytm dashboard, Developer Settings, API Keys. Test and live have different values. Keep double quotes around the key in `.env`: a `#` in it would otherwise cut it short. In Vercel's settings paste it without quotes. |
| `PAYTM_WEBSITE` | "Website" value shown with the keys. Default `WEBSTAGING` for test, `DEFAULT` for live. |
| `PHONEPE_ENV` | `sandbox` for test mode, `production` for real payments. |
| `PHONEPE_CLIENT_ID`, `PHONEPE_CLIENT_VERSION`, `PHONEPE_CLIENT_SECRET` | From the PhonePe Business dashboard, Developer Settings. Test mode and production have different values. |
| `PHONEPE_WEBHOOK_USERNAME`, `PHONEPE_WEBHOOK_PASSWORD` | The username and password you choose when you create the webhook in the PhonePe dashboard. |
| `ADMIN_USER`, `ADMIN_PASSWORD` | Login for `/admin`. The admin area stays locked until a password is set. |
| `DATA_DIR` | Folder where orders and enquiries are saved. Default `./data`. Back it up. Not used on Vercel. |
| `CRON_SECRET` | Vercel only. Any long random value; lets Vercel's daily cron call the payment recheck. |
| `GROQ_API_KEY` | Key for the website assistant, free from <https://console.groq.com/keys>. The chat box stays hidden until this is set. |
| `GROQ_MODEL`, `GROQ_FAST_MODEL` | Optional. Comma-separated Groq model names, best first, for writing the answer and for the search step. |
| `TRUST_PROXY` | Leave at `1` on normal hosting (the host's HTTPS proxy sits in front of the app). |

The merchant key, client secret and admin password live only in `.env` on the server. They are never sent to the browser and `.env` is excluded from git.

## Paytm setup

1. In the Paytm for Business dashboard open **Developer Settings, API Keys** and copy the **test** Merchant ID, Merchant Key and Website into `.env` (or Vercel's Environment Variables), with `PAYTM_ENV=staging`.
2. Set `SITE_URL` to the exact public address. Paytm sends customers back to it.
3. In the dashboard's webhook settings, set the payment notification URL to `https://YOUR-DOMAIN/paytm/webhook`. It is checked with the merchant key, so there is nothing else to configure.
4. Restart or redeploy. `/healthz` should show `"gateway":"PAYTM"` and `"paytm":"staging"`. Place one test order that succeeds, one that fails and one you cancel.
5. To go live, put in the **live** Merchant ID, Key and Website, set `PAYTM_ENV=production`, redeploy, and make one small real payment.

Payment confirmation works as described under PhonePe below, using Paytm's Transaction Status API.

## PhonePe setup

Only needed if PhonePe is used instead of Paytm.


1. Sign in at <https://business.phonepe.com> and complete Payment Gateway onboarding for DKC&P Eco Formulations Pvt Ltd (PAN, GST, bank account, website address). PhonePe checks that the site shows contact details, terms, refund and shipping policies; these pages are already in the footer.
2. **Developer Settings**: switch **Test Mode** on and copy the Client ID, Client Version and Client Secret into `.env` with `PHONEPE_ENV=sandbox`.
3. **Developer Settings, Webhook, Create Webhook**: URL `https://YOUR-DOMAIN/phonepe/webhook`, choose a username and password, tick `checkout.order.completed` and `checkout.order.failed`. Put the same username and password in `.env`.
4. Restart the site. `/healthz` should show `"phonepe":"sandbox"` and `"webhook":true`. Place a test order and pay with PhonePe's test instruments.
5. When PhonePe activates the live account: switch Test Mode off, copy the **production** credentials, create the webhook again in production mode, set `PHONEPE_ENV=production`, restart, and make one small real payment to confirm.

How payment confirmation works:

* The site creates the payment on the server, with the amount taken from the catalogue (never from the browser).
* After the customer pays, and again when PhonePe calls the webhook, the site asks PhonePe's Order Status API directly. An order is marked paid only when PhonePe reports `COMPLETED` for the full order amount.
* A background check every five minutes covers customers who close the browser early. The admin order page also has a **Recheck payment** button.
* A payment for the wrong amount, or a second payment on the same order, is flagged in the admin area instead of being silently accepted.

## Website assistant (chat box)

A chat box on every page answers customer questions about products, usage, prices, payment, delivery and policies, in the language the customer writes in.

* It answers only from what the site itself says. At start-up the product pages, policies, Kisan Sevak list, contact details and payment steps are cut into small passages (`src/knowledge.js`). For each question a small model turns the question into English search words, the best passages are looked up, and the main model writes the answer from those passages and the price list (`src/assistant.js`). If the site does not cover a question, the assistant says so and gives the phone numbers.
* It cannot see orders or payments and does not take orders.
* It runs on Groq's free plan, which limits requests and tokens per minute and per day for each model. When one model is at its limit the next one in `GROQ_MODEL` is used; when all are, the customer is asked to try again in a minute or use WhatsApp. For more traffic, upgrade the Groq plan; nothing in the site changes.
* Questions are sent to Groq to prepare the answer. The site does not save them; the conversation is kept in the visitor's browser until the tab is closed. The Privacy Policy page says this.
* To switch it on: create a key at <https://console.groq.com/keys>, put it in `GROQ_API_KEY` (in `.env`, or in Vercel's Environment Variables, then redeploy). `/healthz` shows `"assistant":true`.

To try the chat box without a key, run the stand-in in a second terminal and add these two lines to `.env` (never on the live site). It is not an AI; it only shows which parts of the site were found for a question.

```bash
npm run fake-groq
```

```
GROQ_BASE_URL=http://localhost:4200/openai/v1
GROQ_API_KEY=local-fake
```

## UPI QR payments

Set in `data/settings.json` under `upi`. The QR shown on the order page contains the UPI ID, payee name, exact amount and the order number as the note.

These payments are not verified automatically. The customer's UPI reference appears in the admin area under **UPI payments to verify**. Check the bank or UPI app for that amount, then press **Mark as paid** on the order.

To turn UPI QR off, set `"enabled": false`.

## Admin area

`https://YOUR-DOMAIN/admin` (browser asks for the admin username and password).

* Orders with payment and delivery status, filters and a CSV download.
* Order page: customer details with call and WhatsApp links, payment attempts, recheck, confirm UPI payment, delivery status and tracking number (shown to the customer on their order page), cancel unpaid order.
* Enquiries from the contact form.

Refunds are made in the dashboard of the gateway that took the payment; the site does not issue refunds.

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
| Marathi, Gujarati, Bengali, Tamil and Kannada interface text | `src/locales/mr.js`, `gu.js`, `bn.js`, `ta.js`, `kn.js` |
| Page layout | `views/*.ejs`, styles in `public/css/site.css` |

Restart the site after changing files in `data/` or `src/`.

**Delivery charge.** `shipping.flatPaise` is `0` because the old store did not publish a fixed charge. Set a flat amount in paise, and optionally `freeAbovePaise`, if delivery should be charged online.

Every page is available in seven languages from the language menu in the header: English, Hindi (`/hi`), Marathi (`/mr`), Gujarati (`/gu`), Bengali (`/bn`), Tamil (`/ta`) and Kannada (`/kn`), for example `/ta/shop`. The menus, buttons, cart, checkout, order and contact pages are translated. Product descriptions, policies and the long pages stay as the business wrote them; the chat box can explain them in the customer's language. The translations were written with the site and should be read once by a native speaker of each language. To add a language, add it to `LANGS` in `src/i18n.js` and add a file in `src/locales`; a test fails if any text is missing.

## Putting it online

The site needs hosting that can run a Node.js application. **GoDaddy Website Builder and Hostinger Website Builder cannot run it**; those products only host their own builder pages. Orders are saved to a folder on disk, or on Vercel to a private Blob store. Options:

**A. GoDaddy or Hostinger hosting with cPanel / hPanel "Node.js app" support**

1. Upload the project folder without `node_modules` (File Manager or git).
2. In the panel open **Setup Node.js App** (GoDaddy cPanel) or **Node.js** (Hostinger hPanel) and create an application: Node 20 or newer, application root = the uploaded folder, startup file = `server.js`.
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

**D. Vercel**

Vercel runs the site as a function with no writable disk, so orders and enquiries are kept in a **private Vercel Blob store** instead of the `data` folder. Nothing else changes.

1. Import the GitHub repository at <https://vercel.com/new>. No build settings are needed; every push to `main` redeploys.
2. In the project open **Storage**, create a **Blob** store, choose **Private** and the Mumbai region, and connect it to the project (all environments). This adds `BLOB_STORE_ID` to the project. The store must be private: it holds customer names, phone numbers and addresses.
3. In **Settings, Environment Variables** add `ADMIN_USER`, `ADMIN_PASSWORD`, `CRON_SECRET`, `GROQ_API_KEY`, and the PhonePe values when you have them. `SITE_URL` is only needed once a custom domain is attached; before that the site uses its `vercel.app` address.
4. Redeploy. `/healthz` should show `"storage":"blob"`. Until the Blob store is connected it shows `"storage":"none"`: the pages work but checkout is switched off.

Differences on Vercel: the payment recheck runs once a day from Vercel Cron (`vercel.json`) instead of every five minutes; the webhook and the customer's order page still confirm payments straight away. Functions run in Mumbai (`bom1`). To back up orders, download the `orders/` folder from the Blob store in the Vercel dashboard, or use **Download CSV** in `/admin`.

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
src/orders.js        orders and enquiries (one JSON document each)
src/storage.js       where those documents live: a folder on disk, or Vercel Blob
src/locales/         interface text for Marathi, Gujarati, Bengali, Tamil, Kannada
src/knowledge.js     search over the site's own content, for the assistant
src/assistant.js     the website assistant (Groq API)
src/admin.js         admin area
src/catalog.js       products, prices, cart totals
views/               page templates (EJS)
public/              styles, browser scripts, images
data/                products, settings, page content; orders and enquiries at runtime
tools/fake-phonepe.js  local stand-in for PhonePe, for development only
vercel.json          Vercel region and daily cron
test/                automated tests
```
