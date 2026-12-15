# Cyan Bay API

NestJS + Prisma 7 (PostgreSQL adapter) + PostgreSQL. See the main README for setup.

## Structure

| Folder | What it does |
|---|---|
| `prisma/schema.prisma` | Tables (users, branches, service areas, products, prices, customers, accounts, transactions, lines, day closes, audit log, SMS codes, refresh tokens) |
| `prisma/migrations/` | SQL migrations, including the database rules (balanced entries, closed-day locks, append-only audit, balance view) |
| `prisma/seed.ts` | Starting data and the first owner |
| `src/auth` | Staff and customer sign-in, app sign-up, SMS codes, refresh tokens, password change |
| `src/users` | Staff accounts (owner), rider sign-out codes |
| `src/setup` | Branches, service areas, products, area and counter prices with effective dates |
| `src/customers` | Customers: add, approve with own prices, reject, review again, deactivate, prices, statement; `/me` for the customer app |
| `src/ledger` | Chart of accounts, the posting service (the only way money enters the books), ledgers and balances, owner journal |
| `src/day-close` | Close, status, owner reopen |
| `src/audit` | Audit log |
| `src/sms` | SMS providers: console (development) and Eocean |
| `src/common` | Auth guard and roles, Pakistan dates, phone numbers, database error handling |

## Roles

`OWNER`, `ADMIN`, `ACCOUNTANT`, `BRANCH_REP`, `RIDER` (staff) and customers (customer app). Each endpoint declares who may call it; the Master branch is visible to the owner only.

## Which close locks which entry

| Entry made by | Locked when this role closes the day |
|---|---|
| Owner | owner |
| Admin, rider, customer app | admin |
| Accountant | accountant |
| Branch rep | that rep (`rep:<id>`) |

## API docs

Swagger UI at `/docs` when the API is running.
