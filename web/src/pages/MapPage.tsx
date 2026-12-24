import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Anchor, Badge, Group, ScrollArea, SegmentedControl, Select, SimpleGrid, Stack, Text, TextInput } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { Link, useSearchParams } from 'react-router-dom';
import { api } from '../api';
import { dateLabel, timeLabel, todayPk } from '../format';
import { Card, Page } from '../components/ui';

/** Google Maps key for the web app (Maps JavaScript API). Without it the page shows the list with "Open in Google Maps" links. */
const KEY = import.meta.env.VITE_GOOGLE_MAPS_KEY as string | undefined;

type Staff = { id: string; name: string; phone: string; branch: string | null; status: string; lat: number | null; lng: number | null; at: string };
const REP = '#0E6E7C';
const REP_STATUS: Record<string, string> = { ON: 'Sharing location', BLOCKED: 'Location blocked', UNAVAILABLE: 'Location not available' };
type Pin = { id: string; number: string; name: string; phone: string; address: string | null; area: string | null; areaId: string | null; lat: number; lng: number; today: { kind: string; status: string; deliveredAt: string | null; reason: string | null } | null };

const COLORS = { pending: '#E03131', delivered: '#2F9E44', 'not-delivered': '#F08C00', offday: '#7048E8', other: '#868E96' };
const state = (p: Pin) => (!p.today ? 'other' : p.today.status === 'pending' && p.today.kind === 'offday' ? 'offday' : p.today.status) as keyof typeof COLORS;
const LABEL: Record<string, string> = { pending: 'Planned, pending', offday: 'Off-day, pending', delivered: 'Delivered', 'not-delivered': 'Not delivered', other: 'Not planned today' };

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

/** Customers on a map: today's planned and off-day stops coloured by status; everyone else in grey. Owner and admin. */
export default function MapPage() {
  const [params, setParams] = useSearchParams();
  const date = params.get('date') || todayPk();
  const [area, setArea] = useState<string | null>(null);
  const [show, setShow] = useState('today');
  const areas = useQuery({ queryKey: ['areas'], queryFn: () => api<any[]>('/setup/areas') });
  const { data } = useQuery({ queryKey: ['map', date, area], queryFn: () => api<{ pins: Pin[]; staff: Staff[]; unpinned: any[]; withoutPin: number }>('/reports/map', { query: { date, area } }), refetchInterval: 60_000 });
  const pins = useMemo(() => (data?.pins ?? []).filter((p) => show === 'all' || p.today), [data, show]);
  const staff = useMemo(() => data?.staff ?? [], [data]);
  const counts = Object.fromEntries(Object.keys(COLORS).map((k) => [k, (data?.pins ?? []).filter((p) => state(p) === k).length]));
  return (
    <Page title="Map" actions={<Group><Select w={190} placeholder="All service areas" clearable value={area} onChange={setArea} data={(areas.data ?? []).map((a) => ({ value: a.id, label: a.name }))} /><TextInput type="date" value={date} onChange={(e) => setParams({ date: e.currentTarget.value })} /></Group>}>
      <Group justify="space-between" wrap="wrap">
        <Group gap="md">{Object.entries(COLORS).map(([k, c]) => <Group key={k} gap={6}><span style={{ width: 12, height: 12, borderRadius: 6, background: c, display: 'inline-block' }} /><Text size="sm">{LABEL[k]} ({counts[k] ?? 0})</Text></Group>)}</Group>
        <SegmentedControl value={show} onChange={setShow} data={[{ value: 'today', label: `Stops on ${dateLabel(date)}` }, { value: 'all', label: 'All customers' }]} />
      </Group>
      {KEY ? <GoogleMap pins={pins} staff={staff} /> : <Alert color="yellow" title="Map key not set">Add a Google Maps key (VITE_GOOGLE_MAPS_KEY) to show the map. Until then, use the list below: each customer opens in Google Maps.</Alert>}
      {staff.length > 0 && <Card p="sm"><Text fw={600} size="sm" mb={4}>Branch reps signed in</Text>
        {staff.map((s) => <Group key={s.id} justify="space-between" wrap="wrap"><Group gap={8}><span style={{ width: 10, height: 10, background: s.status === 'BLOCKED' ? COLORS.pending : REP, flex: 'none' }} /><Text size="sm">{s.name} · {s.branch ?? 'No branch'} · {s.phone}</Text></Group>
          <Group gap={8}><Text size="xs" c={s.status === 'BLOCKED' ? 'red' : 'dimmed'}>{REP_STATUS[s.status]} · {s.status === 'ON' ? 'seen' : 'since'} {dateLabel(s.at)} {timeLabel(s.at)}</Text>{s.lat != null && <Anchor size="xs" href={`https://www.google.com/maps?q=${s.lat},${s.lng}`} target="_blank" rel="noreferrer">{s.status === 'ON' ? 'Google Maps' : 'Last seen here'}</Anchor>}</Group></Group>)}
      </Card>}
      <SimpleGrid cols={{ base: 1, md: data?.unpinned.length ? 2 : 1 }}>
        <Card p="xs"><ScrollArea h={KEY ? 260 : 520}>
          <Stack gap={4}>
            {pins.map((p) => (
              <Group key={p.id} justify="space-between" wrap="nowrap" px={6} py={2}>
                <Group gap={8} wrap="nowrap"><span style={{ width: 10, height: 10, borderRadius: 5, background: COLORS[state(p)], flex: 'none' }} />
                  <div><Anchor component={Link} to={'/customers/' + p.id} size="sm" fw={600}>{p.name} · {p.number}</Anchor><Text size="xs" c="dimmed">{p.phone} · {p.area ?? 'no area'}{p.address ? ' · ' + p.address : ''}</Text></div></Group>
                <Group gap={6} wrap="nowrap">
                  <Text size="xs" c="dimmed">{LABEL[state(p)]}{p.today?.deliveredAt ? ' ' + timeLabel(p.today.deliveredAt) : ''}{p.today?.reason ? ' · ' + p.today.reason : ''}</Text>
                  <Anchor size="xs" href={`https://www.google.com/maps?q=${p.lat},${p.lng}`} target="_blank" rel="noreferrer">Google Maps</Anchor>
                </Group>
              </Group>))}
            {!pins.length && <Text size="sm" c="dimmed" p="sm">No customers with a location to show.</Text>}
          </Stack>
        </ScrollArea></Card>
        {!!data?.unpinned.length && <Card p="sm">
          <Text fw={600} size="sm">Stops without a location ({data.unpinned.length})</Text>
          <Text size="xs" c="dimmed" mb="xs">The rider's app saves the location at the next delivery.</Text>
          {data.unpinned.map((c) => <Text key={c.id} size="sm">{c.name} · {c.number} · {c.phone}{c.address ? ' · ' + c.address : ''}</Text>)}
        </Card>}
      </SimpleGrid>
      {data && data.withoutPin > 0 && <Text size="xs" c="dimmed">{data.withoutPin} customer{data.withoutPin > 1 ? 's have' : ' has'} no location yet.</Text>}
      <Badge variant="light" color="gray" w="fit-content">Updates every minute</Badge>
    </Page>
  );
}

function GoogleMap({ pins, staff }: { pins: Pin[]; staff: Staff[] }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<any>(null);
  const markers = useRef<any[]>([]);
  const info = useRef<any>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let cancelled = false;
    loadMaps().then((g) => {
      if (cancelled || !el.current) return;
      map.current ??= new g.Map(el.current, { center: { lat: 24.8966, lng: 67.1931 }, zoom: 12, mapTypeControl: false, streetViewControl: false });
      info.current ??= new g.InfoWindow();
      markers.current.forEach((m) => m.setMap(null));
      markers.current = pins.map((p) => {
        const m = new g.Marker({ position: { lat: p.lat, lng: p.lng }, map: map.current, title: `${p.name} · ${p.number}`,
          icon: { path: g.SymbolPath.CIRCLE, scale: 8, fillColor: COLORS[state(p)], fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } });
        m.addListener('click', () => {
          const div = document.createElement('div');
          div.style.fontFamily = 'inherit';
          const line = (t: string, bold = false) => { const d = document.createElement('div'); d.textContent = t; if (bold) d.style.fontWeight = '700'; div.appendChild(d); };
          line(`${p.name} · ${p.number}`, true); line(p.phone); if (p.address) line(p.address); line(LABEL[state(p)] + (p.today?.reason ? ' · ' + p.today.reason : ''));
          const a = document.createElement('a'); a.href = `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`; a.target = '_blank'; a.textContent = 'Directions'; div.appendChild(a);
          info.current.setContent(div); info.current.open({ map: map.current, anchor: m });
        });
        return m;
      });
      for (const s of staff.filter((x) => x.lat != null)) markers.current.push(new g.Marker({ position: { lat: s.lat, lng: s.lng }, map: map.current, zIndex: 1000, title: `${s.name} · ${s.branch ?? 'Branch rep'} · ${REP_STATUS[s.status]} · ${timeLabel(s.at)}`,
        icon: { path: 'M-9 -9H9V9H-9z', fillColor: s.status === 'BLOCKED' ? COLORS.pending : REP, fillOpacity: 1, strokeColor: '#fff', strokeWeight: 2 } }));
      if (pins.length) { const b = new g.LatLngBounds(); pins.forEach((p) => b.extend({ lat: p.lat, lng: p.lng })); map.current.fitBounds(b, 40); if (pins.length === 1) map.current.setZoom(15); }
    }).catch((e) => setErr(e.message));
    return () => { cancelled = true; };
  }, [pins, staff]);
  if (err) return <Alert color="red">{err} Check the key and that the Maps JavaScript API is enabled for it.</Alert>;
  return <div ref={el} style={{ height: 520, borderRadius: 8, border: '1px solid #DCE7EA' }} />;
}
