import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'api/session.dart';
import 'config.dart';
import 'providers.dart';
import 'push.dart';
import 'screens/auth_screen.dart';
import 'screens/shell.dart';
import 'screens/splash_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await Session.load();
  await Push.init();
  if (Session.signedIn) Push.register();
  runApp(const ProviderScope(child: CustomerApp()));
}

class CustomerApp extends ConsumerStatefulWidget {
  const CustomerApp({super.key});
  @override
  ConsumerState<CustomerApp> createState() => _CustomerAppState();
}

class _CustomerAppState extends ConsumerState<CustomerApp> {
  final _nav = GlobalKey<NavigatorState>();

  @override
  void initState() {
    super.initState();
    Session.onEnded = () {
      if (!mounted) return;
      ref.read(tabProvider.notifier).state = 0;
      ref.read(qrOpenProvider.notifier).state = false;
      ref.read(offDayOpenProvider.notifier).state = false;
      _nav.currentState?.pushAndRemoveUntil(MaterialPageRoute(builder: (_) => const AuthScreen(notice: 'Your session has ended. Please sign in again.')), (_) => false);
    };
  }

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'Cyan Bay',
      navigatorKey: _nav,
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        colorScheme: ColorScheme.fromSeed(seedColor: const Color(CB.teal), primary: const Color(CB.teal)),
        useMaterial3: true,
        scaffoldBackgroundColor: const Color(CB.bg),
        cardTheme: const CardThemeData(color: Colors.white, elevation: 0, margin: EdgeInsets.zero, shape: RoundedRectangleBorder(borderRadius: BorderRadius.all(Radius.circular(16)), side: BorderSide(color: Color(0xFFDCE7EA)))),
        inputDecorationTheme: const InputDecorationTheme(border: OutlineInputBorder(), filled: true, fillColor: Colors.white),
        filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(minimumSize: const Size(48, 52), textStyle: const TextStyle(fontSize: 16, fontWeight: FontWeight.w600))),
      ),
      home: SplashScreen(next: Session.signedIn ? const Shell() : const AuthScreen()),
    );
  }
}
