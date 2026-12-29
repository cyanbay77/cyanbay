# Cyan Bay API

NestJS + Prisma 7 (PostgreSQL adapter) + PostgreSQL. See the main README for setup.

## Structure

| Folder | What it does |
|---|---|
| `prisma/schema.prisma` | Tables (users, branches, service areas, products, prices, customers, accounts, transactions, lines, day closes, audit log, SMS codes, refresh tokens, bottle moves, stock moves, visits, handovers, customer branch discounts, staff locations, off-day bookings, notifications, points, store, banners, payment notices, complaints) |
| `prisma/migrations/` | SQL migrations, including the database rules (balanced entries, closed-day locks, append-only audit, balance view) |
| `prisma/seed.ts` | Starting data and the first owner |
| `src/auth` | Staff and customer sign-in, app sign-up, SMS codes, temporary customer passwords from the owner, refresh tokens, password change |
| `src/users` | Staff accounts (owner), rider sign-out codes |
| `src/setup` | Branches, service areas, products, area and counter prices with effective dates |
| `src/customers` | Customers: add, approve with own prices, reject, review again, deactivate, prices, statement; `/me` for the customer app |
| `src/ledger` | Chart of accounts, the posting service (the only way money enters the books), ledgers and balances, owner journal |
| `src/deliveries` | Rider route, QR lookup, deliveries / payments / empties with the default split, no-QR sales and allocation, not-delivered visits, rider summary |
| `src/bottles` | Bottles with each customer, deposit needed (rate of the day each bottle went out, newest released first), bottles & deposit statement, return approvals |
| `src/handovers` | Cash and stock handovers, and branch deposits into JazzCash / bank confirmed by the accountant (in transit until accepted) |
| `src/offday` | Off-day bookings (customer app) and staff cancellation |
| `src/day-close` | Close (admin: blocked while returns wait or no-QR sales are unallocated; alerts customers about missed deliveries), status, owner reopen |
| `src/money` | Balance moves (water bill ↔ deposit; owner posts, admin requests), cash expenses, JazzCash and bank entries |
| `src/branch` | Branch rep's app: refills and bottle sales, cash collected, rentals and returns, expenses, correcting his own entries while the day is open, entries and ledgers, day-close figures, location, store |
| `src/stock` | Bottles for sale per holder (Master branch, branches, admin and riders): stock bought, movements, count corrections |
| `src/dashboard` | Dashboard figures per role, approval counts |
| `src/notify` | Customer notifications: saved, then pushed through Firebase every 15 s when `FCM_SERVICE_ACCOUNT` is set |
| `src/loyalty` | Points earned per bottle (rules with effective dates), 12-month expiry (oldest used first), owner adjustments |
| `src/store` | Store items, customer orders (cash or points), cancel window, delivery posts the sale |
| `src/photos` | Photos of store items and banners: checked, saved in `UPLOAD_DIR/<category>/<id>/`, half link in the database, full link in responses |
| `src/custapp` | Customer app home, alerts, banners, payment notices (accountant confirms), complaints |
| `src/reports` | Water sold, meter check and readings, P&L, cash flow, branches, service areas, customer balances, segments (rules in `app_settings`), month-end checklist, trial balance, map |
| `src/audit` | Audit log |
| `src/sms` | SMS providers: console (development) and Eocean |
| `src/common` | Auth guard and roles, Pakistan dates, phone numbers, database error handling |

## Roles

`OWNER`, `ADMIN`, `ACCOUNTANT`, `BRANCH_REP`, `RIDER` (staff) and customers (customer app). Each endpoint declares who may call it; the owner and the admin can read everything, including the Master branch, while only the owner edits setup and customers.

## Which close locks which entry

| Entry made by | Locked when this role closes the day |
|---|---|
| Owner | owner |
| Admin, rider, customer app | admin |
| Accountant | accountant |
| Branch rep | that rep (`rep:<id>`) |

## API docs

Swagger UI at `/docs` when the API is running.
