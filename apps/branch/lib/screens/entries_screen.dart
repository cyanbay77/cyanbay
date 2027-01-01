import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../data.dart';
import '../format.dart';
import '../nav.dart';
import '../widgets/common.dart';

/// Opens the entry in its form, while the rep may still correct it.
class EditButton extends ConsumerWidget {
  final Entry e;
  const EditButton(this.e, {super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) => e.edit == null ? const SizedBox() : SmallButton('Edit', color: teal, outlined: true, onPressed: () => ref.read(navProvider.notifier).state = Dest.edit(e));
}

int _stockQty(String? note) => RegExp(r'(\d+) ×').allMatches(note ?? '').fold(0, (s, m) => s + int.parse(m[1]!));

class EntriesScreen extends ConsumerWidget {
  const EntriesScreen({super.key});
  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final q = ref.watch(entriesProvider), d = q.valueOrNull, cats = ref.watch(categoriesProvider).valueOrNull ?? const [];
    if (d == null) return Gap(12, q.hasError ? loadError(q.error) : const [Text('Loading…', style: s13)]);
    final rows = [for (final r in rowsOf(d['rows'])) Entry.of(r)];
    return Gap(12, [
      ...loadError(q.error),
      Text('Sales today PKR ${fmt(d['salesToday'])} · ${d['count']} entries · cash at start of day PKR ${money(d['opening'])}', style: s13),
      for (final e in rows)
        EntryRow(
          left: [
            Text(describe(e, cats.where((c) => c.$1 == e.edit?.category).firstOrNull?.$2), style: t13b),
            if (e.other.isNotEmpty) Text(e.other, style: other),
            Text('${time12(e.createdAt)} · ${e.ref} · ${typeLabel(e.type)}', style: s11),
          ],
          right: [
            Text(e.type.startsWith('stock') ? 'Qty ${_stockQty(e.note)}' : 'PKR ${fmt(e.amount)}', style: t14b),
            Text('Cash ${signed(e.move)}', style: s11.copyWith(color: e.move > 0 ? green : e.move < 0 ? red : null)),
            Text('Cash after ${money(e.balance)}', style: s11),
            EditButton(e),
          ],
        ),
      if (rows.isEmpty) const Text('Nothing recorded today yet.', style: s13),
    ]);
  }
}
