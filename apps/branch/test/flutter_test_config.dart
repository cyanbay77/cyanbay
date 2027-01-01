import 'dart:async';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';

/// Uses the app's own fonts, so a text that does not fit is a real problem.
Future<void> testExecutable(FutureOr<void> Function() run) async {
  TestWidgetsFlutterBinding.ensureInitialized();
  for (final (family, files) in [('Inter', ['Inter-Regular', 'Inter-Medium', 'Inter-SemiBold', 'Inter-Bold']), ('SpaceGrotesk', ['SpaceGrotesk-Bold'])]) {
    final l = FontLoader(family);
    for (final f in files) { l.addFont(rootBundle.load('assets/fonts/$f.ttf')); }
    await l.load();
  }
  await run();
}
