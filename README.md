# Cyan Bay

Water refill and delivery system for Cyan Bay (Pakistan).

| Part | Folder | Stack | Status |
|---|---|---|---|
| API and database | `api/` | Node.js, NestJS, Prisma, PostgreSQL | **Phases 1–2 done** |
| Management web app (owner, admin, accountant, branch rep) | `web/` | React, TypeScript | Phase 3 |
| Customer app (Play Store) | `apps/customer/` | Flutter, Android | Phase 4 |
| Rider app (Play Store) | `apps/rider/` | Flutter, Android | **Phase 2 written, not yet compiled** |

The clickable prototype of every screen is the reference for what each part must do.

## Build plan

1. **Foundation (done):** database, Prisma schema and migrations, login (mobile + password, SMS codes), roles, staff users, branches, service areas, products, prices with effective dates, customers (sign-up, approval, rejection, deactivation, own prices), double-entry ledger, statements, day close and owner reopen, audit log.
2. **Rider app and deliveries (done):** route (planned + off-day), QR lookup, deliveries/payments/empties with the default split (water bill, then deposit, then advance), bottles and deposits (each bottle keeps the deposit rate of the day it went out; returns release the newest first), more-empties-than-filled returns waiting for owner/admin approval (bottles and deposit amount, editable until the day closes), no-QR sales and allocation, not-delivered reasons, cash handovers, off-day bookings (customer side API), admin day-close checks. Rider app in Flutter with an offline queue.
3. Management web app: approvals (customers, bottle returns, balance moves, no-QR allocation), ledgers, handovers, day close checks, Today's activity, map.
4. Customer app: home (total to pay, off-day bookings, alerts, banners), statements (cash, bottles, deposit, points), store, profile.
5. Reports and month-end: P&L, cash flow, litres sold, segments, exports.
6. Testing with real users.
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
```

First sign-in: the owner (phone from `SEED_OWNER_PHONE`) asks for an SMS code with `POST /auth/otp/request`, then sets a password with `POST /auth/otp/verify`. With `SMS_PROVIDER=console` the code is printed in the API log.

Or run everything with Docker: `docker compose up --build`.

## Tests

```bash
cd api
npm run test:e2e   # recreates the test database (TEST_DATABASE_URL) and runs the end-to-end tests
```

GitHub Actions runs the type check, checks that the migrations match the Prisma schema, and runs the tests on every push.

## SMS (Eocean)

`api/src/sms/sms.service.ts` sends all SMS through one interface. Set `SMS_PROVIDER=eocean` and the `EOCEAN_*` values in `.env`. **Before going live, confirm Eocean's API endpoint, field names and response format from their documentation** and adjust `EoceanSmsProvider.buildRequest()` and `parseResponse()`; nothing else changes.

## Notes for developers

- The two migrations were written by hand (Prisma's migration engine could not be downloaded in the build environment). Run `npx prisma migrate diff --from-migrations prisma/migrations --to-schema prisma/schema.prisma --shadow-database-url <url>` once to confirm there is no difference; CI does this on every push.
- New schema changes: edit `prisma/schema.prisma`, then `npm run db:migrate:dev -- --name <change>`.
- Database rules (triggers, views) live in SQL migrations, next to the Prisma ones.
