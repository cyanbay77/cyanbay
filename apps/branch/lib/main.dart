import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'auth.dart';
import 'config.dart';
import 'screens/shell.dart';
import 'screens/sign_in_screen.dart';
import 'theme.dart';
import 'widgets/common.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  Auth.i.start();
  runApp(const ProviderScope(child: BranchApp()));
}

class BranchApp extends StatefulWidget {
  const BranchApp({super.key});
  @override
  State<BranchApp> createState() => _BranchAppState();
}

class _BranchAppState extends State<BranchApp> {
  final _nav = GlobalKey<NavigatorState>();
  AuthStatus? _last;

  @override
  void initState() {
    super.initState();
    Auth.i.addListener(_changed);
  }

  @override
  void dispose() {
    Auth.i.removeListener(_changed);
    super.dispose();
  }

  /// The session is over: an open scanner or question must not stay on top of the sign-in screen.
  void _changed() {
    if (Auth.i.status == AuthStatus.signedOut && _last != AuthStatus.signedOut) _nav.currentState?.popUntil((r) => r.isFirst);
    _last = Auth.i.status;
  }

  @override
  Widget build(BuildContext context) => MaterialApp(
        title: 'Cyan Bay Branch',
        navigatorKey: _nav,
        debugShowCheckedModeBanner: false,
        theme: branchTheme(),
        home: ListenableBuilder(
          listenable: Auth.i,
          builder: (_, _) => AnnotatedRegion<SystemUiOverlayStyle>(
            value: Auth.i.status == AuthStatus.signedIn ? SystemUiOverlayStyle.light : SystemUiOverlayStyle.dark,
            child: switch (Auth.i.status) {
              AuthStatus.loading => const Scaffold(body: Center(child: CircularProgressIndicator(color: Color(CB.teal)))),
              AuthStatus.signedOut => const SignInScreen(),
              AuthStatus.offline => Scaffold(body: FullMessage(title: "Data didn't load", text: 'Check the internet, then try again.', button: 'Try again', onPressed: Auth.i.load)),
              AuthStatus.signedIn => const Shell(),
            },
          ),
        ),
      );
}
