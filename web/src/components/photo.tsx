import { useEffect, useState } from 'react';
import { Button, FileButton, Group, Image, Input, Text } from '@mantine/core';
import { api } from '../api';
import { fail } from './ui';

/** What the form will do on Save: undefined = keep the photo, null = remove it, a file = use this one. */
export type PhotoChange = Blob | null | undefined;

export function savePhoto(path: string, change: PhotoChange) {
  if (change === undefined) return;
  if (change === null) return api(path + '/photo', { method: 'DELETE' });
  const body = new FormData();
  body.append('photo', change, 'photo');
  return api(path + '/photo', { method: 'POST', body });
}

/** Shrinks a picture in the browser (longest side 1000 px), so uploads are quick and phones load small files. */
async function shrink(file: File, max = 1000): Promise<Blob> {
  const img = await createImageBitmap(file).catch(() => { throw new Error('This file cannot be opened. Choose a JPG, PNG or WebP picture.'); });
  const k = Math.min(1, max / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas'), g = canvas.getContext('2d')!;
  canvas.width = Math.max(1, Math.round(img.width * k)); canvas.height = Math.max(1, Math.round(img.height * k));
  const draw = () => g.drawImage(img, 0, 0, canvas.width, canvas.height);
  const encode = (type: string) => new Promise<Blob | null>((done) => canvas.toBlob(done, type, 0.85));
  draw();
  let out = await encode('image/webp');
  if (out?.type !== 'image/webp') { // Safari cannot write WebP: use JPG on white (JPG has no transparency)
    g.fillStyle = '#fff'; g.fillRect(0, 0, canvas.width, canvas.height); draw();
    out = await encode('image/jpeg');
  }
  if (!out) throw new Error('This picture could not be prepared. Try another one.');
  return out;
}

export const Thumb = ({ src }: { src?: string | null }) => (src ? <Image src={src} alt="" w={44} h={44} radius="sm" fit="cover" /> : <Text c="dimmed">—</Text>);

/** Choose, change or remove a photo, with a preview. Nothing is sent until the form is saved. */
export function PhotoField({ current, value, onChange, hint }: { current?: string | null; value: PhotoChange; onChange: (v: PhotoChange) => void; hint: string }) {
  const [preview, setPreview] = useState<string>();
  useEffect(() => {
    if (!value) { setPreview(undefined); return; }
    const url = URL.createObjectURL(value);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [value]);
  const shown = value === null ? null : preview ?? current;
  const pick = async (f: File | null) => { if (f) try { onChange(await shrink(f)); } catch (e) { fail((e as Error).message); } };
  return (
    <Input.Wrapper label="Photo (optional)" description={hint + ' JPG, PNG or WebP.'}>
      <Group mt={6}>
        {shown && <Image src={shown} alt="Photo preview" w={96} h={96} radius="md" fit="cover" />}
        <FileButton onChange={pick} accept="image/jpeg,image/png,image/webp">{(p) => <Button {...p} variant="outline" className="cb-upload">{shown ? 'Change photo' : 'Choose photo'}</Button>}</FileButton>
        {shown && <Button variant="light" color="red" onClick={() => onChange(current ? null : undefined)}>Remove photo</Button>}
      </Group>
    </Input.Wrapper>
  );
}
