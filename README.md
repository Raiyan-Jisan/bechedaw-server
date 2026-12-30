# Bechedaw.com API

Express API for the Bechedaw.com marketplace. Better Auth runs only in the
client app; this server verifies its JWT using a module-scoped, cached JWKS
client and reads account roles and status from MongoDB.

## Stack

- Node.js, Express 5, MongoDB Node driver, and `jose`
- ESLint flat config with `eslint-plugin-import`
- Separate Next.js client and Express server repositories

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env` and set the variables listed below.
3. Start the server with `npm run dev` (port 8000 by default).
4. Run `npm run seed` to add eight categories, fourteen approved listings, and
   demo seller profile records.

The seed creates no password accounts. To make test accounts, register a
Buyer (`user`) or Seller (`seller`) through the client. To make an Admin test
account, register a Buyer, then update that user's `role` to `admin` directly
in the local MongoDB database. To approve a Seller test account, set its
`sellerStatus` to `approved`. Use accounts and email addresses you control;
the seeded demo seller records cannot sign in.

## Environment variable names

`PORT`, `NODE_ENV`, `MONGODB_URI`, `MONGODB_DATABASE`, `CLIENT_URL`,
`JWT_ISSUER`, `JWT_AUDIENCE`, `IMGBB_API_KEY`, and `STRIPE_SECRET_KEY`.
`JWT_ISSUER` and `JWT_AUDIENCE` default to `CLIENT_URL`; do not set either to a
localhost URL in production.

## API foundation

- `GET /` — API status
- `GET /api/health` — MongoDB connectivity check
- `GET/PATCH /api/users/me` — authenticated account profile
- `POST /api/uploads/image` — authenticated profile image upload to ImgBB
- `GET /api/seller-applications/mine` — current account application status
- `POST /api/seller-applications` — submit business details and an identity document
- `GET /api/seller-applications/admin` — admin review queue
- `GET /api/seller-applications/admin/:id/document` — admin-only private document access
- `PATCH /api/seller-applications/admin/:id` — admin approval or rejection
- `/api/categories`, `/api/listings`, `/api/orders`, `/api/payments`,
  `/api/reviews`, and `/api/notifications` — modular API mount points

Seller applications are unique while pending. NID/identity documents are
stored as MongoDB binary data, never on a public image host, and only the
admin review route can retrieve them. MongoDB indexes are created on
connection for all eight marketplace collections, including unique keys for
category slugs, pending seller applications, payment transaction IDs, payment
order IDs, and review order IDs.

## Project layout

`server.js` starts the local HTTP server. `index.js` exports the Express app
for Vercel. `src/app.js` configures middleware and mounts modules under
`src/modules/<name>/`; each module has a route, controller, service, and model.
Shared MongoDB configuration and JWT/role middleware live under `src/config/`
and `src/middlewares/`.
