# Cyan Bay

Water refill and delivery system for Cyan Bay (Pakistan).

| Part | Folder | Stack | Status |
|---|---|---|---|
| API and database | `api/` | Node.js, NestJS, Prisma, PostgreSQL | **Phases 1–5 done** |
| Management web app (owner, admin, accountant, branch rep) | `web/` | React, TypeScript | **Phases 3 and 5 done** |
| Customer app (Play Store) | `apps/customer/` | Flutter, Android | **Phase 4 done** (analyzed and tested; APK not built yet) |
| Rider app (Play Store) | `apps/rider/` | Flutter, Android | **Phase 2 done** (analyzed and tested; APK not built yet) |
| Branch rep app | `apps/branch/` | Flutter, Android | Same screens as `branch-web-app/`; test APK built, not released yet |

The clickable prototype of every screen is the reference for what each part must do.

## Build plan

1. **Foundation (done):** database, Prisma schema and migrations, login (mobile + password, SMS codes), roles, staff users, branches, service areas, products, prices with effective dates, customers (sign-up, approval, rejection, deactivation, own prices), double-entry ledger, statements, day close and owner reopen, audit log.
2. **Rider app and deliveries (done):** route (planned + off-day), QR lookup, deliveries/payments/empties with the default split (water bill, then deposit, then advance), bottles and deposits (each bottle keeps the deposit rate of the day it went out; returns release the newest first), more-empties-than-filled returns waiting for owner/admin approval (bottles and deposit amount, editable until the day closes), no-QR sales and allocation, not-delivered reasons, cash handovers, off-day bookings (customer side API), admin day-close checks. Rider app in Flutter with an offline queue.
3. **Management web app (done):** dashboard, Today's activity, approvals (customers, bottle returns, no-QR, handovers, balance moves, deactivations), customers (statements: water, bottles, deposit; prices; move balance), ledgers with CSV, handovers, JazzCash & bank, day close with checks (admin: returns, no-QR, undelivered reasons; accountant: statements match; rep: cash count → shortage register, stock count, meter with a reason above the accepted difference), setup, audit trail; branch rep's phone app (refills, bottle sales from stock, collections, rentals, expenses, corrections, ledgers, cash and stock handovers, close, store). Map moves to Phase 5.
4. **Customer app and push (done):** home (banners, total to pay with credit limit, breakdown, next delivery, off-day orders with cancel, latest 3 alerts), statements (cash, bottles, deposit, points), store (cash or points), alerts, profile (prices, QR, payment notices, complaints, change password). API: notifications (saved, then pushed by Firebase), loyalty points (earned per bottle, 12-month expiry, owner adjustments), store orders, banners, payment notices, complaints. Web: store orders, banners and store items setup, payment notices for the accountant, complaints in approvals, customer points.
5. **Reports, month-end and map (done):** month-end checklist and trial balance, P&L by month, 12-month cash flow, water sold (by day/month, channel, branch) with the meter check (information only), branches, service areas, customer balances, customer segments (owner-set rules), CSV exports, map of customers and today's stops (Google Maps key), meter readings (branch rep at close; owner/admin), points-expiry alert a month ahead.
6. **Management app brought in line with the prototype (done):** dashboard cards and bottles by holder, notifications, register, litres sold with system vs meter, P&L and cash flow that open and close, rider activity with corrections, full customers table with sales people, cash and inventory ledgers with In / Out, cash handovers, day close with counts and checklist, delivery plan, deactivated customers, and Setup lists (products, loyalty points per product, expense categories, rider entries, data check).
7. Testing with real users.
7. Hosting and go-live (provider chosen then), Play Store release.

## Rules built into the database

- Every entry balances (debits = credits); PostgreSQL refuses anything else.
- A closed day is locked: entries in it cannot be added, changed or deleted until the owner reopens it with a reason.
- The audit log can only be added to.
- Money is whole rupees; dates are Pakistan dates; times are stored in UTC and shown in Pakistan time.
- Corrections are new entries; posted entries are never overwritten.

## Run it locally

Needs Node.js 22+ and PostgreSQL 16 (or Docker).

```bash
# 1. database (or use your own PostgreSQL)
docker compose up -d db

# 2. API
cd api
cp .env.example .env          # set DATABASE_URL, JWT_SECRET, OTP_SECRET
npm install                   # also generates the Prisma client
npx prisma migrate deploy     # creates the tables and rules
npm run db:seed               # branches, areas, products, prices, first owner
npm run dev                   # http://localhost:3000, API docs at /docs
npm run db:demo               # optional: demo staff (password demo1234), customers and entries

# 3. web app
cd ../web && npm install && npm run dev   # http://localhost:5173
```

First sign-in: the owner (phone from `SEED_OWNER_PHONE`) asks for an SMS code with `POST /auth/otp/request`, then sets a password with `POST /auth/otp/verify`. With `SMS_PROVIDER=console` the code is printed in the API log.

Or run everything with Docker: `docker compose up --build`.

## Tests

```bash
cd api
npm run test:e2e   # recreates the test database (TEST_DATABASE_URL) and runs the end-to-end tests
```

GitHub Actions runs the type check, checks that the migrations match the Prisma schema, and runs the tests on every push.

## Photos (store items and banners)

The owner uploads them in the web app (Setup). Files are saved by the API, not inside any app:

```
api/uploads/shop-items/<item id>/<random>.webp
api/uploads/banners/<banner id>/<random>.webp
```

- `photo_url` in the database keeps the half link (`/uploads/banners/…`). The API adds `PUBLIC_URL` when it answers; without it (development) it uses the address the app called.
- The browser shrinks the picture before sending (longest side 1000 px). The API accepts JPG, PNG and WebP up to 5 MB.
- Photos are public to anyone with the link: do not use this for private files such as payment proofs.
- **In production:** set `PUBLIC_URL`, keep `UPLOAD_DIR` on a permanent disk (Docker uses the `uploads` volume), back it up with the database, and let the web server in front accept 6 MB uploads (nginx: `client_max_body_size 6m`).

## SMS (Eocean)

`api/src/sms/sms.service.ts` sends all SMS through one interface. Set `SMS_PROVIDER=eocean` and the `EOCEAN_*` values in `.env`. **Before going live, confirm Eocean's API endpoint, field names and response format from their documentation** and adjust `EoceanSmsProvider.buildRequest()` and `parseResponse()`; nothing else changes.

## Notes for developers

- The two migrations were written by hand (Prisma's migration engine could not be downloaded in the build environment). Run `SHADOW_DATABASE_URL=<empty scratch database> npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --exit-code` to confirm there is no difference (Prisma 7 reads the shadow database from `prisma.config.ts`, and it must not be the main database); CI does this on every push.
- New schema changes: edit `prisma/schema.prisma`, then `npm run db:migrate:dev -- --name <change>`.
- Database rules (triggers, views) live in SQL migrations, next to the Prisma ones.
