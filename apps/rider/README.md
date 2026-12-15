# Cyan Bay rider app (Flutter, Android)

What it does: sign in (first sign-in and forgotten password by SMS code), today's route (pending first, then delivered,
planned vs off-day), scan the customer's QR or type the number, record a delivery (19L, 13L, empties back, cash) with a
confirmation, see the bill and how the cash was split (water bill → deposit → advance), more empties than filled goes to
approval, not delivered with a reason, no-QR sale (name and mobile optional), hand cash to the admin or owner, and work
without signal: entries are saved on the phone with a unique id and sent automatically later.

> **Status: written but not yet compiled.** The build environment could not download Flutter or its packages.
> Run the steps below once; fix any small compile issue the analyzer reports.

## First-time setup

```bash
cd apps/rider
flutter create . --platforms=android --org pk.cyanbay --project-name cyanbay_rider   # adds the android/ folder
flutter pub get
```

Add to `android/app/src/main/AndroidManifest.xml` (inside `<manifest>`):

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.CAMERA" />
<uses-permission android:name="android.permission.ACCESS_FINE_LOCATION" />
<uses-permission android:name="android.permission.ACCESS_COARSE_LOCATION" />
```

For local testing over plain http also add `android:usesCleartextTraffic="true"` to the `<application>` tag (not for release).

## Run

```bash
flutter run --dart-define=API_URL=http://10.0.2.2:3000     # emulator → API on your computer
flutter build apk --release --dart-define=API_URL=https://<your-api>
```

## Code

| File | What |
|---|---|
| `lib/api/` | HTTP client (token refresh), secure session storage |
| `lib/data/outbox.dart` | Offline queue (SQLite): every entry gets a clientId, is saved, then sent; retried every 20 s and when the app opens |
| `lib/data/providers.dart` | Route (with a saved copy for no signal) and today's summary |
| `lib/screens/` | Sign-in, home and route, stop (delivery entry / not delivered), QR scan, no-QR sale, handover |

Notes: SQLite through `sqflite` is used for the offline queue instead of `drift` (no code generation needed). Push notifications
(Firebase Cloud Messaging) are added in Phase 4 together with the customer app.
