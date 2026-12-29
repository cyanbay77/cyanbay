import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api/session.dart';
import 'data/outbox.dart';
import 'location.dart';
import 'screens/home_screen.dart';
import 'screens/login_screen.dart';
import 'theme.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Session.load();
  await Outbox.i.open();
  runApp(const ProviderScope(child: RiderApp()));
}

class RiderApp extends StatefulWidget {
  const RiderApp({super.key});
  @override
  State<RiderApp> createState() => _RiderAppState();
}

class _RiderAppState extends State<RiderApp> with WidgetsBindingObserver {
  final _nav = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    Session.onEnded = () {
      RiderLocation.i.stop(reportOff: false);
      _nav.currentState?.pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => const LoginScreen(notice: 'Your session has ended. Please sign in again. Entries not sent yet are kept on this phone.')), (_) => false);
    };
    WidgetsBinding.instance.addObserver(this);
    Outbox.i.flush();
    if (Session.signedIn) RiderLocation.i.start();
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) {
      Outbox.i.flush(); // send anything that waited for signal
      if (Session.signedIn && RiderLocation.i.state != 'on') RiderLocation.i.start();
    }
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Cyan Bay Rider',
      navigatorKey: _nav,
      debugShowCheckedModeBanner: false,
      theme: riderTheme(),
      home: Session.signedIn ? const HomeScreen() : const LoginScreen(),
    );
  }
}
