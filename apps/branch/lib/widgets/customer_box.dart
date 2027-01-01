import 'dart:async';
import 'package:flutter/material.dart';
import '../api/api_client.dart';
import '../config.dart';
import '../data.dart';
import '../format.dart';
import '../screens/scan_screen.dart';
import 'common.dart';

/// Scan the customer's QR or search by name, number or mobile; then his balance and bottles.
class CustomerBox extends StatefulWidget {
  final bool required;
  final Picked? who;
  final Customer? customer;
  final Object? error;
  final ValueChanged<Picked?> onPick;
  final ValueChanged<String> onType;
  const CustomerBox({super.key, required this.required, required this.who, required this.customer, required this.error, required this.onPick, required this.onType});
  @override
  State<CustomerBox> createState() => _CustomerBoxState();
}

class _CustomerBoxState extends State<CustomerBox> {
  late final q = TextEditingController(text: widget.who?.name);
  Timer? _wait;
  List<Json>? hits; // null until the search for the text in the box has answered
  Object? searchError;

  @override
  void dispose() { _wait?.cancel(); q.dispose(); super.dispose(); }

  void _typed(String v) {
    widget.onType(v);
    if (widget.who != null) widget.onPick(null);
    _wait?.cancel();
    setState(() { hits = null; searchError = null; });
    final text = v.trim();
    if (text.length >= 2) _wait = Timer(const Duration(milliseconds: 300), () => _search(text));
  }

  Future<void> _search(String text) async {
    List<Json>? found;
    Object? error;
    try { found = rowsOf((await Api.i.get('/customers', {'q': text, 'take': 6}))['rows']).where((h) => h['status'] != 'REJECTED').take(5).toList(); } catch (e) { error = e; }
    if (mounted && widget.who == null && q.text.trim() == text) setState(() { hits = found; searchError = error; });
  }

  void _pick(Picked p) {
    q.text = p.name;
    widget.onType(p.name);
    FocusScope.of(context).unfocus();
    setState(() { hits = null; searchError = null; });
    widget.onPick(p);
  }

  void _clear() {
    q.clear();
    widget.onType('');
    widget.onPick(null);
    setState(() => hits = null);
  }

  Future<void> _scan() async {
    FocusScope.of(context).unfocus();
    final c = await Navigator.push<Customer>(context, MaterialPageRoute(builder: (_) => const ScanScreen()));
    if (c == null || !mounted) return;
    _pick((number: c.number, name: c.name, status: c.status));
    toast(context, '${c.name} · ${c.number} scanned.');
  }

  @override
  Widget build(BuildContext context) {
    final who = widget.who, c = widget.customer, err = searchError ?? widget.error;
    const line = Expanded(child: Divider(color: Color(0xFFE3ECEE)));
    return Panel(
      child: Gap(8, [
        if (who == null) ...[
          FilledButton.icon(style: FilledButton.styleFrom(backgroundColor: const Color(CB.ink), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 15, fontWeight: FontWeight.w600)), onPressed: _scan, icon: const Icon(Icons.qr_code_scanner, size: 22), label: const Text('Scan customer QR')),
          const Row(spacing: 8, children: [line, Text('or search', style: s11), line]),
        ],
        Labeled(widget.required ? 'Customer · scan QR or type ID, number, name or IDN' : 'Customer (optional) · leave empty for walk-in',
            child: TextField(controller: q, onChanged: _typed, textInputAction: TextInputAction.search, decoration: InputDecoration(hintText: widget.required ? 'Find the customer' : 'Walk-in customer'))),
        for (final h in who == null ? hits ?? const <Json>[] : const <Json>[])
          OutlinedButton(
            style: OutlinedButton.styleFrom(alignment: Alignment.centerLeft, backgroundColor: const Color(CB.soft), foregroundColor: const Color(CB.ink), side: const BorderSide(color: Color(CB.line)), shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)), textStyle: const TextStyle(fontFamily: 'Inter', fontSize: 13)),
            onPressed: () => _pick((number: h['number'], name: h['name'], status: h['status'])),
            child: Text('${h['name']} · ${h['number']} · ${h['phone']}'),
          ),
        if (who == null && hits != null && hits!.isEmpty) Text('No customer found.${widget.required ? '' : ' Clear the box for a walk-in.'}', style: s12),
        ...loadError(err),
        if (who != null && c == null && err == null && who.status != 'PENDING') const Text('Loading…', style: s12),
        if (who != null && c != null)
          Container(
            padding: const EdgeInsets.all(10),
            decoration: BoxDecoration(color: const Color(CB.soft), borderRadius: BorderRadius.circular(10)),
            child: Row(spacing: 8, children: [
              Expanded(
                child: Column(crossAxisAlignment: CrossAxisAlignment.start, spacing: 2, children: [
                  Text(c.name, style: t14b),
                  Text([c.number, if (c.idn != null) c.idn!, '${c.bottles} × 19L on rent'].join(' · '), style: s12),
                  Text.rich(TextSpan(style: const TextStyle(fontSize: 12), children: [TextSpan(text: c.waterBalance < 0 ? 'Advance ' : 'Balance '), TextSpan(text: 'PKR ${fmt(c.waterBalance.abs())}', style: TextStyle(fontWeight: FontWeight.w700, color: c.waterBalance > c.creditLimit ? red : null)), TextSpan(text: ' · limit PKR ${fmt(c.creditLimit)}')])),
                ]),
              ),
              SmallButton('Clear', color: const Color(CB.slate), outlined: true, onPressed: _clear),
            ]),
          ),
      ]),
    );
  }
}
