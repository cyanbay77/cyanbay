# Cyan Bay management web app (React)

Owner, admin and accountant on a computer; branch reps on a phone-sized layout.

| Role | Pages |
|---|---|
| Owner | Dashboard, Today's activity, Approvals, Customers, Store orders, Map, Reports (all), Ledgers, Handovers, JazzCash & bank, Day close (and reopen), Setup (staff, service areas, prices), Audit trail |
| Admin | Dashboard, Today's activity, Approvals, Customers, Store orders, Map, Reports (water sold, branches, service areas, customer balances, segments), Ledgers (no Master branch, no JazzCash/bank), Handovers (and hand cash to the owner), Day close |
| Accountant | Dashboard (JazzCash, bank), JazzCash & bank entries, Ledgers (JazzCash, bank), Day close (must match statements) |
| Branch rep (phone) | Counter (walk-in or account customer), Rentals (rent out / bottles back for approval), Cash (expenses, hand over), Close (meter reading, cash count) |

Approvals: new customers (owner sets area, prices, credit limit, bottles already with the customer), bottle returns (bottles and deposit amount, customer balances now and after), no-QR allocation, handovers, balance moves (admin requests, owner approves), deactivations.
Every reject / deactivate / cancel asks for confirmation; changes apply only on Save. All dates and times are Pakistan time.

## Run

```bash
cd web
npm install
npm run dev          # http://localhost:5173 — /api is forwarded to the API on port 3000
npm run build        # production files in dist/; set VITE_API_URL to the API address
```

Settings (in `web/.env` or at build time): `VITE_API_URL` (API address in production), `VITE_GOOGLE_MAPS_KEY`
(Google Maps JavaScript API key for the Map page; restrict it to your web address in Google Cloud). Without the key the
Map page shows the list of stops with "Google Maps" links.

Demo data: in `api/`, on an empty seeded database with the API running, `npm run db:demo` creates staff (password `demo1234`), customers and sample entries.

## Reports (Phase 5)

All by posting date, Pakistan dates, with CSV export. The admin's reports leave out the Master branch.

| Report | Who | What |
|---|---|---|
| Month-end | Owner | Checklist (open days, returns, no-QR, balance moves, handovers must clear; notices, store orders, complaints for information), month's P&L, trial balance |
| Profit & loss | Owner | Months as columns: revenue and expense lines, net profit |
| Cash flow | Owner | 12 months: opening, money in (customer payments, walk-in sales), money out (expenses), owner money, closing |
| Water sold | Owner, admin | 19L / 13L / open water / litres / revenue by day or month, channel and branch; meter check |
| Branches | Owner, admin | Revenue, expenses, litres, cash held, customers, bottles out per branch |
| Service areas | Owner, admin | Customers, new, sales, not-delivered visits, bottles out, water owed, deposit due |
| Customer balances | Owner, admin | Water bill, bottles, deposit due, total to pay, credit limit, last payment |
| Customer segments | Owner, admin | New, Heavy, Regular, Occasional, Slipping, Lost, with the reason; owner edits the rules |

The demo (`npm run db:demo`) adds 120 days of history so every report has figures.
