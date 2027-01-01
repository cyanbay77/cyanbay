import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'data.dart';
import 'forms.dart';

enum Page { home, entries, ledger, handover, close, store, form }

/// The screen that is open. Every screen goes back to Home.
class Dest {
  final Page page;
  final FormKey? form;
  final Entry? entry; // being corrected
  const Dest(this.page) : form = null, entry = null;
  const Dest.newEntry(FormKey this.form) : page = Page.form, entry = null;
  Dest.edit(Entry this.entry) : page = Page.form, form = entry.form;
}

final navProvider = StateProvider.autoDispose<Dest>((ref) => const Dest(Page.home));
