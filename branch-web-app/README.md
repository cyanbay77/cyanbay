# Cyan Bay branch web app

The branch rep's app for the phone, built screen by screen from the prototype (`BranchRep.dc.html`). It uses the same API and database as the other apps.

## Run

```bash
# 1. the API must be running (see ../api): http://localhost:3000
# 2. this app
cd branch-web-app
npm install
npm run dev        # http://localhost:5174 — /api is forwarded to port 3000
npm run build      # production files in dist/; set VITE_API_URL to the API address
```

Use `API_URL=http://localhost:3001 npm run dev` if the API is on another port. In production, send every address to `index.html`.

Only branch reps with a branch can sign in. With the demo data: `03007778888`, password `demo1234`.

**On a phone, the camera and the location need an https address** (or localhost). On plain http the app shows "Location not available", entries still work, and customers are found by searching.

## Screens and API

| Screen | File | API |
|---|---|---|
| Sign in, first sign-in by SMS code | `screens/SignIn.tsx` | `/auth/staff/login`, `/auth/otp/*`, `/auth/me`, `/auth/logout` |
| Location | `location.tsx` | `/branch/location` |
| Home | `screens/Home.tsx` | `/branch/home` |
| Refill, sell, collect cash, rent out, receive back, cash give, expense; corrections | `screens/TxForm.tsx` | `/branch/counter-sales`, `payments`, `rentals`, `rental-returns`, `refunds`, `expenses`, `entries/:id`, `blocked-sales` |
| Find a customer, scan QR | `screens/CustomerBox.tsx`, `Scanner.tsx` | `/customers`, `/branch/customers/:number` |
| Today's entries | `screens/Entries.tsx` | `/branch/entries` |
| Cash and inventory ledger | `screens/Ledger.tsx` | `/branch/ledger`, `/branch/stock-ledger` |
| Handover | `screens/Handover.tsx` | `/handovers`, `/handovers/parties` |
| Close day | `screens/Close.tsx` | `/branch/close`, `/day-close` |
| Store | `screens/Store.tsx` | `/branch/store` |

The API makes every final check (credit limit, stock, cash held, closed day); the app shows the same messages earlier.
