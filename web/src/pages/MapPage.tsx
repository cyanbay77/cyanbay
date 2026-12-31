import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Anchor, Badge, Group, ScrollArea, SegmentedControl, Select, SimpleGrid, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { dateLabel, timeLabel, todayPk } from '../format';
import { Card, Page } from '../components/ui';

/** Google Maps key for the web app (Maps JavaScript API). Without it the page shows the list with "Open in Google Maps" links. */
const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;

type Rider = { id: string; name: string; phone: string; areas: string[]; status: string; lat: number | null; lng: number | null; at: string | null };
const RIDER = '#2563EB';
const RIDER_STATUS: Record<string, string> = { ON: 'Sharing location', BLOCKED: 'Location blocked', UNAVAILABLE: 'Location not available', OFF: 'Not sharing location' };
type Pin = { id: string; number: string; name: string; phone: string; address: string | null; area: string | null; areaId: string | null; lat: number; lng: number; today: { kind: string; status: string; deliveredAt: string | null; reason: string | null } | null };

const COLORS = { pending: '#B42318', delivered: '#1C7A3E', 'not-delivered': '#D97706', offday: '#5B3FD1', other: '#5B6770' };
const state = (p: Pin) => (!p.today ? 'other' : p.today.status === 'pending' && p.today.kind === 'offday' ? 'offday' : p.today.status) as keyof typeof COLORS;
const LABEL: Record<string, string> = { pending: 'Planned, pending', offday: 'Off-day, pending', delivered: 'Delivered', 'not-delivered': 'Not delivered', other: 'Not planned today' };
const stale = (at: string | null) => !!at && Date.now() - Date.parse(at) > 5 * 60_000;

let loader: Promise<any> | null = null;
function loadMaps(): Promise<any> {
  const w = window as any;
  if (w.google?.maps) return Promise.resolve(w.google.maps);
  loader ??= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(KEY!)}&v=weekly`;
    s.async = true;
    s.onload = () => resolve(w.google.maps);
    s.onerror = () => { loader = null; reject(new Error('Google Maps could not load.')); };
    document.head.appendChild(s);
  });
  return loader;
}

/** Delivery pins and rider pins. Owner and admin. */
export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || todayPk();
  const live = date === todayPk();
  const [area, setArea] = useState<string | null>(null);
  const [show, setShow] = useState('today');
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const { data } = useQuery({ queryKey: ['map', date, area], queryFn: () => api<{ pins: Pin[]; riders: Rider[]; unpinned: any[]; withoutPin: number }>('/reports/map', { query: { date, area } }), refetchInterval: live ? 15_000 : 60_000 });
  const pins = useMemo(() => (data?.pins ?? []).filter((p) => show === 'all' || p.today), [data, show]);
  const riders = useMemo(() => data?.riders ?? [], [data]);
  const counts = Object.fromEntries(Object.keys(COLORS).map((k) => [k, (data?.pins ?? []).filter((p) => state(p) === k).length]));
  return (
    <Page title="Map" actions={<Group justify="flex-end"><Select w={190} placeholder="All service areas" clearable value={area} onChange={setArea} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} /><TextInput type="date" value={date} onChange={(e) => setParams({ date: e.currentTarget.value })} /></Group>}>
      <Group justify="space-between" wrap="wrap">
        <Group gap={14}>
          {Object.entries(COLORS).map(([k, c]) => <Group key={k} gap={6}><span style={{ width: 12, height: 12, borderRadius: 6, background: c, display: 'inline-block' }} /><Text size="xs" c="gray.8">{LABEL[k]} ({counts[k] ?? 0})</Text></Group>)}
          <Group gap={6}><span style={{ width: 12, height: 12, borderRadius: 6, background: RIDER, display: 'inline-block' }} /><Text size="xs" c="gray.8">Rider ({riders.filter((r) => r.lat != null).length})</Text></Group>
        </Group>
        <SegmentedControl value={show} onChange={setShow} data={[{ value: 'today', label: `Stops on ${dateLabel(date)}` }, { value: 'all', label: 'All customers' }]} />
      </Group>
      {KEY ? <GoogleMap pins={pins} riders={live ? riders : []} fitKey={`${date}|${area ?? ''}|${show}|${riders.map((r) => r.id + (r.lat != null ? '1' : '0')).join()}`} /> : <Alert color="yellow" title="Map key not set">Add a Google Maps key (VITE_GOOGLE_MAPS_KEY) to show the map. Until then, use the list below: each customer opens in Google Maps.</Alert>}
      {live && riders.length > 0 && <Card p="sm"><Text fw={600} size="sm" mb={4}>Riders</Text>
        {riders.map((r) => <Group key={r.id} justify="space-between" wrap="wrap"><Group gap={8}><span style={{ width: 10, height: 10, borderRadius: 5, background: r.status === 'ON' && !stale(r.at) ? RIDER : COLORS.other, flex: 'none' }} /><Text size="sm">{r.name} · {r.areas.join(', ') || 'no area'} · {r.phone}</Text></Group>
          <Group gap={8}><Text size="xs" c={r.status === 'BLOCKED' ? 'red' : 'dimmed'}>{RIDER_STATUS[r.status] ?? r.status}{r.at ? ` · ${stale(r.at) ? 'last seen' : 'seen'} ${dateLabel(r.at)} ${timeLabel(r.at)}` : ''}</Text>{r.lat != null && <Anchor size="xs" href={`https://www.google.com/maps?q=${r.lat},${r.lng}`} target="_blank" rel="noreferrer">{r.status === 'ON' ? 'Google Maps' : 'Last seen here'}</Anchor>}</Group></Group>)}
      </Card>}
      <SimpleGrid cols={{ base: 1, md: data?.unpinned.length ? 2 : 1 }}>
        <Card p="xs"><ScrollArea h={KEY ? 260 : 520}>
          <div className="cb-list">
            {pins.map((p) => (
              <Group key={p.id} justify="space-between" wrap="nowrap" px={6}>
                <Group gap={8} wrap="nowrap"><span style={{ width: 10, height: 10, borderRadius: 5, background: COLORS[state(p)], flex: 'none' }} />
                  <div><Anchor component={Link} to={'/customers/' + p.id} size="sm" fw={600}>{p.name} · {p.number}</Anchor><Text size="xs" c="dimmed">{p.phone} · {p.area ?? 'no area'}{p.address ? ' · ' + p.address : ''}</Text></div></Group>
                <Group gap={6} wrap="nowrap">
                  <Text size="xs" fw={700} c={COLORS[state(p)]}>{LABEL[state(p)]}{p.today?.deliveredAt ? ' ' + timeLabel(p.today.deliveredAt) : ''}{p.today?.reason ? ' · ' + p.today.reason : ''}</Text>
                  <Anchor size="xs" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">Google Maps</Anchor>
                </Group>
              </Group>))}
            {!pins.length && <Text size="sm" c="dimmed" p="sm">No customers with a location to show.</Text>}
          </div>
        </ScrollArea></Card>
        {!!data?.unpinned.length && <Card p="sm">
          <Text fw={600} size="sm">Stops without a location ({data.unpinned.length})</Text>
          <Text size="xs" c="dimmed" mb="xs">The rider's app saves the location at the next delivery.</Text>
          {data.unpinned.map((c) => <Text key={c.id} size="sm">{c.name} · {c.number} · {c.phone}{c.address ? ' · ' + c.address : ''}</Text>)}
        </Card>}
      </SimpleGrid>
      {data && data.withoutPin > 0 && <Text size="xs" c="dimmed">{data.withoutPin} customer{data.withoutPin > 1 ? 's have' : ' has'} no location yet.</Text>}
      <Badge variant="light" color="gray" w="fit-content">{live ? 'Riders update every 15 seconds' : 'Updates every minute'}</Badge>
    </Page>
  );
}

function GoogleMap({ pins, riders, fitKey }: { pins: Pin[]; riders: Rider[]; fitKey: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const pinMarks = useRef(new Map<string, any>());
  const riderMarks = useRef(new Map<string, any>());
  const pinData = useRef(pins);
  const riderData = useRef(riders);
  const info = useRef<any>(null);
  const fitted = useRef('');
  const [err, setErr] = useState('');
  pinData.current = pins;
  riderData.current = riders;
  useEffect(() => {
    let cancelled = false;
    loadMaps().then((g) => {
      if (cancelled || !el.current) return;
      map.current ??= new g.Map(el.current, { center: { lat: 24.8966, lng: 67.1931 }, zoom: 12, mapTypeControl: false, streetViewControl: false });
      info.current ??= new g.InfoWindow();
      const keepPins = new Set(pins.map((p) => p.id));
      for (const [id, m] of pinMarks.current) if (!keepPins.has(id)) { m.setMap(null); pinMarks.current.delete(id); }
      for (const p of pins) {
        const pos = { lat: p.lat, lng: p.lng };
        const icon = { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: COLORS[state(p)], fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 };
        let m = pinMarks.current.get(p.id);
        if (m) { m.setPosition(pos); m.setIcon(icon); m.setTitle(`${p.name} · ${p.number}`); }
        else {
          m = new g.Marker({ position: pos, map: map.current, title: `${p.name} · ${p.number}`, icon });
          m.addListener('click', () => {
            const pin = pinData.current.find((x) => x.id === p.id) ?? p;
            const div = document.createElement('div');
            div.style.fontFamily = 'inherit';
            const line = (t: string, bold = false) => { const d = document.createElement('div'); d.textContent = t; if (bold) d.style.fontWeight = '700'; div.appendChild(d); };
            line(`${pin.name} · ${pin.number}`, true); line(pin.phone); if (pin.address) line(pin.address); line(LABEL[state(pin)] + (pin.today?.reason ? ' · ' + pin.today.reason : ''));
            info.current.setContent(div); info.current.open({ map: map.current, anchor: m });
          });
          pinMarks.current.set(p.id, m);
        }
      }
      const liveRiders = riders.filter((x) => x.lat != null && x.lng != null);
      const keepRiders = new Set(liveRiders.map((r) => r.id));
      for (const [id, m] of riderMarks.current) if (!keepRiders.has(id)) { m.setMap(null); riderMarks.current.delete(id); }
      for (const r of liveRiders) {
        const pos = { lat: r.lat!, lng: r.lng! };
        const icon = { path: g.SymbolPath.CIRCLE, scale: 12, fillColor: r.status === 'ON' && !stale(r.at) ? RIDER : COLORS.other, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 };
        const title = `${r.name} · Rider · ${RIDER_STATUS[r.status] ?? r.status}`;
        let m = riderMarks.current.get(r.id);
        if (m) { m.setPosition(pos); m.setIcon(icon); m.setTitle(title); }
        else {
          m = new g.Marker({ position: pos, map: map.current, zIndex: 1100, title, label: { text: r.name.slice(0, 1).toUpperCase(), color: '#fff', fontSize: '11px', fontWeight: '700' }, icon });
          m.addListener('click', () => {
            const rider = riderData.current.find((x) => x.id === r.id) ?? r;
            const div = document.createElement('div');
            div.style.fontFamily = 'inherit';
            const line = (t: string, bold = false) => { const d = document.createElement('div'); d.textContent = t; if (bold) d.style.fontWeight = '700'; div.appendChild(d); };
            line(rider.name, true); line(rider.phone); line((RIDER_STATUS[rider.status] ?? rider.status) + (rider.at ? ` · ${timeLabel(rider.at)}` : ''));
            info.current.setContent(div); info.current.open({ map: map.current, anchor: m });
          });
          riderMarks.current.set(r.id, m);
        }
      }
      if (fitted.current !== fitKey) {
        const b = new g.LatLngBounds();
        pins.forEach((p) => b.extend({ lat: p.lat, lng: p.lng }));
        liveRiders.forEach((r) => b.extend({ lat: r.lat!, lng: r.lng! }));
        if (!b.isEmpty()) { map.current.fitBounds(b, 40); if (pins.length + liveRiders.length === 1) map.current.setZoom(15); fitted.current = fitKey; }
      }
    }).catch((e) => setErr(e.message));
    return () => { cancelled = true; };
  }, [pins, riders, fitKey]);
  if (err) return <Alert color="red">{err} Check the key and that the Maps JavaScript API is enabled for it.</Alert>;
  return <div ref={el} style={{ height: 520, borderRadius: 14, overflow: 'hidden', border: '1px solid #DCE7EA' }} />;
}
