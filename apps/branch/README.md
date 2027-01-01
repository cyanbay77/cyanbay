# Cyan Bay branch app (Flutter, Android)

The branch rep's app for the phone: the same screens, wording and rules as `branch-web-app/`, on the same API and database. Both can be used side by side.

What it does: sign in (first sign-in by SMS code), water refill, sell, collect cash, rent out bottle, receive bottle back, cash give (from the wallet), expense, find a customer by QR or search, today's entries with corrections, cash and inventory ledger, handover, close day, store.

- **It needs a connection to save.** Nothing is kept on the phone to send later (the rider app does that).
- **Location** is shared while the rep is signed in and the app is open. While he blocks it, nothing can be recorded.
- Only branch reps with a branch can sign in. With the demo data: `03007778888`, password `demo1234`.

## Run

```bash
cd apps/branch
flutter pub get
flutter run --dart-define=API_URL=http://10.0.2.2:3000                       # emulator → API on your computer
flutter build apk --debug --dart-define=API_URL=http://<computer's IP>:3000  # test APK for a phone on the same Wi-Fi
flutter build apk --release --dart-define=API_URL=https://<your-api>         # release: https only
```

The API address is fixed when the app is built. **Before the Play Store:** release builds are still signed with the debug key; add your own signing key in `android/app/build.gradle.kts`. The app ID `pk.cyanbay.cyanbay_branch` cannot be changed after the first release.

## Code

| File | What |
|---|---|
| `lib/api/` | HTTP client (token refresh), secure session storage |
| `lib/auth.dart`, `lib/location.dart` | Who is signed in; location sharing |
| `lib/tx_rules.dart` | Totals, limits and messages of the entry forms (same rules as `branch-web-app/src/screens/TxForm.tsx`: change both together) |
| `lib/data.dart` | What is loaded from the API, and the text of an entry |
| `lib/screens/`, `lib/widgets/` | The screens and shared parts |

The API makes every final check (credit limit, stock, cash held, closed day); the app shows the same messages earlier.
