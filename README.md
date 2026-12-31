# Bechedaw.com API

The Bechedaw.com Express API serves a community marketplace for useful,
pre-loved goods in Bangladesh. Better Auth runs only in the Next.js client;
the API verifies JWTs with jose/JWKS and loads authoritative roles and account
status from MongoDB.

**Live URL:** `https://<your-deployed-server-url>`

## Stack and packages

Node.js, Express 5, MongoDB Node.js driver, `jose`, `stripe`,
`@google/genai`, `dotenv`, and `multer`. Development tools include ESLint 10,
`eslint-plugin-import`, `@eslint/js`, `globals`, and nodemon.

## Run locally

1. Run `npm install`.
2. Copy `.env.example` to `.env` and configure the values below.
3. Run `npm run dev` (port 8000 by default).
4. In another terminal, run `npm run seed` for eight categories, fourteen
   approved listings, and demo seller profile records.

Seeded seller records have no passwords. Register Buyer and Seller test users
through the client; promote a local test user to Admin directly in MongoDB.
Never commit `.env` or other secrets.

## Environment variables

`PORT`, `NODE_ENV`, `MONGODB_URI`, `MONGODB_DATABASE`, `CLIENT_URL`,
`JWT_ISSUER`, `JWT_AUDIENCE`, `IMGBB_API_KEY`, `STRIPE_SECRET_KEY`,
`BDT_PER_USD`, `STRIPE_WEBHOOK_SECRET`, `GEMINI_API_KEY`, and `GEMINI_MODEL`. The Gemini model defaults
to `gemini-2.5-flash`. JWT issuer and audience default to `CLIENT_URL`; do not
set localhost values for them in production.

## API overview

- `GET /` and `GET /api/health` — API status and database health.
- `/api/users` — current profile and admin account management.
- `/api/categories` and `/api/listings` — public discovery and protected seller/admin tools.
- `/api/seller-applications` — seller application submission and admin review.
- `/api/orders` and `/api/payments` — buyer/seller order flow, transactions, and admin refunds.
- `/api/reviews` and `/api/wishlist` — listing reviews, buyer reviews, and saved listings.
- `/api/notifications` — private notification list, mark-read, and mark-all-read.
- `/api/dashboard` — protected buyer, seller, and admin aggregation statistics.
- `POST /api/assistant/chat` — public, rate-limited grounded marketplace assistant.

Protected routes verify the token, read role/seller status/ban status from the
database, and return 401 for missing/invalid authentication or 403 for denied
access. Search and table filters use MongoDB queries; dashboard metrics use
aggregation pipelines. Identity documents are private MongoDB binary data
available only to authorized admins.

## Assistant behavior

`POST /api/assistant/chat` accepts a message (maximum 1,000 characters) and at
most six recent conversation messages. It applies an in-memory per-IP limit
of ten requests per ten minutes, and searches only approved, non-removed
listings. Gemini receives safe listing fields and bounded intent summaries,
not raw user messages or conversation history; credential-like current
messages are not forwarded. Listing cards returned to the client are the
exact MongoDB records, and the assistant is instructed not to invent titles,
prices, or availability. If the key is unset or generation fails, the API
returns a friendly degraded response and any verified matches.

## Stripe flow

The server reads BDT prices from MongoDB and creates Stripe Checkout Sessions
in USD using `ceil(priceBdt / BDT_PER_USD)` with a minimum of USD 1 (default
120 BDT/USD). On return, the client asks the server to retrieve the Checkout
Session from Stripe. The API validates completion, payment status, metadata,
buyer, amount, and currency, then transactionally records the unique payment,
confirms the order, and conditionally marks the listing sold. The signature-verified
`POST /api/payments/webhook` endpoint processes `checkout.session.completed`,
so payment confirmation does not depend on the buyer reaching the success page.
Configure `STRIPE_WEBHOOK_SECRET` for that route. Cancelled orders remain retryable.

## Roles and test accounts

`user` is the Buyer role; `seller` accounts remain pending until reviewed;
`admin` accounts are never created through registration. Create local test
accounts with email addresses you control:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin@bechedaw.test` | `<set-in-ADMIN_PASSWORD>` |
| Buyer | `buyer@bechedaw.test` | `<set-locally>` |
| Seller | `seller@bechedaw.test` | `<set-locally>` |

Change a local test account's role/status directly in the development
database as needed. Do not use production accounts or credentials in docs.

## Four implementation challenges

1. **Authorization boundaries:** Keep Better Auth in the client and enforce
   database-authoritative roles and seller approval in Express.
2. **Moderated marketplace data:** Implement listing ownership, review,
   removal, filtering, and pagination with MongoDB.
3. **Payment correctness:** Verify Stripe server-side and coordinate unique
   payment recording with conditional order/listing updates.
4. **Grounded intelligence and analytics:** Build dashboard aggregations and
   retrieve eligible listings before sending safe context to Gemini.

## Project layout

```text
server.js                  Local HTTP server
index.js                   Express app export
src/app.js                 Middleware and route mounts
src/modules/<name>/        Route, controller, service, and model
src/config/                MongoDB, Stripe, and environment setup
src/middlewares/           JWT verification, role checks, error handling
src/utils/                 Validators and shared helpers
seed.js                    Idempotent demo data setup
```
