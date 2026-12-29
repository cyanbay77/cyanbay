# Cyan Bay customer app (Flutter, Android)

What it does: sign up (goes to the admin for approval), sign in, first sign-in and forgotten password by SMS code, or with a temporary password from the owner (the app then asks for the customer's own password).

- **Home:** banners (swipe, auto-move every 5 s), one **Total to pay** with the credit limit in small brackets, the
  breakdown (water bill, deposit; tap to open the statement), next delivery, My QR, order an off-day delivery,
  today's and future off-day orders with **Cancel** (asks to confirm), and the latest 3 alerts (amounts in bold).
- **Statements:** Cash, Bottles (swaps with no net change are hidden), Deposit, Points.
- **Store:** items for cash or points, own orders, cancel within the allowed window.
- **Notifications:** deliveries, payments, off-day booked / cancelled / delivered, store orders, approvals.
- **Profile:** details, my prices, QR, tell us about a JazzCash/bank payment, complaint, change password, sign out.

> **Status:** checked with Flutter 3.50 (`flutter analyze`: no errors or warnings; `flutter test`: passing).
> Not yet built into an APK or tried on a phone (the build environment has no Android SDK).

## First-time setup

```bash
cd apps/customer
flutter pub get        # the android/ folder is included; INTERNET and notification permissions are set
```

### Push notifications (Firebase, one time)

The app works without Firebase (alerts still appear in the Notifications tab); push needs a Firebase project:

1. Create a Firebase project (e.g. "Cyan Bay") at console.firebase.google.com and add an **Android app** with the
   package name from `android/app/build.gradle.kts` (`applicationId`, change it to e.g. `pk.cyanbay.customer` first).
2. Run `dart pub global activate flutterfire_cli` then `flutterfire configure` in this folder. It downloads
   `android/app/google-services.json` and adds the Google services Gradle plugin.
3. In Firebase → Project settings → Service accounts, create a private key and put the JSON (one line) in the API's
   `FCM_SERVICE_ACCOUNT` setting. The API then sends pushes every 15 seconds from saved notifications.

For local testing over plain http add `android:usesCleartextTraffic="true"` to the `<application>` tag (not for release).

## Run and build

```bash
flutter run --dart-define=API_URL=http://10.0.2.2:3000     # emulator → API on your computer
flutter build appbundle --release --dart-define=API_URL=https://<your-api>   # for the Play Store
```

Demo customer (after `npm run db:demo` in `api/`): Fatima Malik, 03214567890, password `demo1234`.

## Code

| File | What |
|---|---|
| `lib/api/` | HTTP client (token refresh), secure session storage |
| `lib/providers.dart` | Home, statements, store, alerts data |
| `lib/push.dart` | Firebase init and device-token registration (optional) |
| `lib/widgets/banners.dart` | Banner carousel |
| `lib/screens/` | Sign-in/sign-up, shell (5 tabs), home, statements, store, alerts, profile |
