# Cyan Bay management web app (React)

Owner, admin and accountant on a computer; branch reps on a phone-sized layout.

| Role | Pages |
|---|---|
| Owner | Dashboard, Today's activity, Approvals, Customers, Ledgers, Handovers, JazzCash & bank, Day close (and reopen), Setup (staff, service areas, prices), Audit trail |
| Admin | Dashboard, Today's activity, Approvals, Customers, Ledgers (no Master branch, no JazzCash/bank), Handovers (and hand cash to the owner), Day close |
| Accountant | Dashboard (JazzCash, bank), JazzCash & bank entries, Ledgers (JazzCash, bank), Day close (must match statements) |
| Branch rep (phone) | Counter (walk-in or account customer), Rentals (rent out / bottles back for approval), Cash (expenses, hand over), Close (cash count) |

Approvals: new customers (owner sets area, prices, credit limit, bottles already with the customer), bottle returns (bottles and deposit amount, customer balances now and after), no-QR allocation, handovers, balance moves (admin requests, owner approves), deactivations.
Every reject / deactivate / cancel asks for confirmation; changes apply only on Save. All dates and times are Pakistan time.

## Run

```bash
cd web
npm install
npm run dev          # http://localhost:5173 — /api is forwarded to the API on port 3000
npm run build        # production files in dist/; set VITE_API_URL to the API address
```

Demo data: in `api/`, on an empty seeded database with the API running, `npm run db:demo` creates staff (password `demo1234`), customers and sample entries.

Not in this phase: map (needs a Google Maps key), reports and month-end (Phase 5).
