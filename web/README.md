# Cyan Bay management web app (React)

Owner, admin and accountant on a computer; branch reps on a phone-sized layout.

| Role | Pages |
|---|---|
| Owner | Dashboard, Notifications (off-day bookings), Register, Cash flow, Profit & loss, Litres sold, Rider activity (and corrections), Today's activity, Approvals, Customers, Store orders, Map, Reports (all), Ledgers, Handovers (cash and stock), Stock (add, hand over, correct), JazzCash & bank, Day close (and reopen; branch reps' counts), Setup (service areas and prices, products, store items, loyalty points, banners, branches, staff, sales people, expense categories, rider entries, data check), Audit trail |
| Admin | Dashboard, Notifications, Litres sold, Rider activity (and corrections), Today's activity, Approvals, Customers, Store orders, Map, Reports (branches, service areas, customer balances, segments, delivery plan, deactivated customers), Ledgers (no Master branch, no JazzCash/bank), Handovers (hand cash to the owner, stock to branches), Stock, Day close |
| Accountant | Dashboard (JazzCash, bank), Handovers (confirm branch deposits), JazzCash & bank entries, Ledgers (JazzCash, bank), Day close (must match statements) |
| Branch rep (phone) | Home (water refill, sell bottles, collect cash, rent out, receive back, expense), Actions (today's entries with corrections, my ledger: cash and inventory, handover, close day), Store, Profile |

Approvals: new customers (owner sets area, prices, credit limit, bottles already with the customer), bottle returns (bottles and deposit amount, customer balances now and after), no-QR allocation, handovers, balance moves (admin requests, owner approves), deactivations.
Every reject / deactivate / cancel asks for confirmation; changes apply only on Save. All dates and times are Pakistan time.

Branch reps share their location while signed in (shown on the Map page). Browsers give it only on an https address; on plain http the app shows "Location not available" and still works. If the rep blocks it, the API refuses his entries until he allows it.

Riders share live location from the rider app while signed in. The Map page shows each rider, updates every 15 seconds, and draws the road to the next pending stop.

Branch app: `src/branch/`, with its own styles (`branch.css`) in the look of the customer app. Branch reps sign in at `/branch`. Scanning a customer's QR
needs a secure (https) address and a browser with a built-in QR reader (Chrome on Android); searching works everywhere.

## Run

```bash
cd web
npm install
npm run dev          # http://localhost:5173 — /api is forwarded to the API on port 3000
npm run build        # production files in dist/; set VITE_API_URL to the API address
```

Settings (in `web/.env` or at build time): `VITE_API_URL` (API address in production), `VITE_GOOGLE_MAPS_KEY`
(Google Maps JavaScript API key for the Map page; restrict it to your web address in Google Cloud). Enable Maps JavaScript API
and Routes API so rider routes can follow the roads. Without the key the Map page shows the list of stops
with "Google Maps" links.

Demo data: in `api/`, on an empty seeded database with the API running, `npm run db:demo` creates staff (password `demo1234`), customers and sample entries.

## Reports (Phase 5)

All by posting date, Pakistan dates, with CSV export. The admin's reports leave out the Master branch.

| Report | Who | What |
|---|---|---|
| Month-end | Owner | Checklist (open days, returns, no-QR, balance moves, handovers must clear; notices, store orders, complaints for information), month's P&L, trial balance |
| Profit & loss (own page) | Owner | 12 months, latest first: sales and expenses open to their accounts, an account opens its ledger |
| Cash flow (own page) | Owner | 12 months, latest first: opening and closing per holder, money in and out down to the customer or category |
| Litres sold (own page) | Owner, admin | Daily, weekly or monthly chart and breakdown by branch, area and bottle type; system vs meter |
| Delivery plan | Owner, admin | Stops for a day per area and rider, printable |
| Deactivated customers | Owner, admin | Bottles still with them, balance, when, by whom and why |
| Branches | Owner, admin | Revenue, expenses, litres, cash held, customers, bottles out per branch |
| Service areas | Owner, admin | Customers, new, sales, not-delivered visits, bottles out, water owed, deposit due |
| Customer balances | Owner, admin | Water bill, bottles, deposit due, total to pay, credit limit, last payment |
| Customer segments | Owner, admin | New, Heavy, Regular, Occasional, Slipping, Lost, with the reason; owner edits the rules |

The demo (`npm run db:demo`) adds 120 days of history so every report has figures.
