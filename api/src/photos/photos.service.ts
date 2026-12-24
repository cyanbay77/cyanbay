import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { mkdir, unlink, writeFile } from 'fs/promises';
import { dirname, resolve, sep } from 'path';
import { PrismaService } from '../common/prisma.service';
import { Actor } from '../common/auth.types';
import { AuditService } from '../audit/audit.service';

/** Each category is a folder: uploads/<category>/<record id>/<random name>.<ext> */
export type PhotoCategory = 'shop-items' | 'banners';
export const UPLOADS = '/uploads/';
export const MAX_PHOTO_BYTES = 5 * 1024 * 1024;
/** Kept outside src and dist, so a new release never touches it. Must be a permanent disk (or a Docker volume). */
export const uploadDir = () => resolve(process.env.UPLOAD_DIR || 'uploads');

/** The type comes from the first bytes, never from the file name or what the browser says. */
function extension(b: Buffer): string | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'jpg';
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'png';
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  return null;
}

/** Photos of store items and banners. The database keeps the half link (/uploads/...); PhotoUrlInterceptor adds the API address. */
@Injectable()
export class PhotosService {
  private log = new Logger('Photos');
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  async set(actor: Actor, category: PhotoCategory, id: string, file?: { buffer: Buffer }) {
    if (!file?.buffer?.length) throw new BadRequestException('Choose a photo.');
    const ext = extension(file.buffer);
    if (!ext) throw new BadRequestException('The photo must be a JPG, PNG or WebP picture.');
    const old = await this.find(category, id);
    // A new name every time, so phones and browsers never show a saved copy of the old photo.
    const link = `${UPLOADS}${category}/${id}/${randomBytes(8).toString('hex')}.${ext}`;
    const path = this.path(link)!;
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.buffer);
    try { return await this.save(actor, category, id, link, old.photoUrl); } catch (e) { await this.erase(link); throw e; }
  }

  async remove(actor: Actor, category: PhotoCategory, id: string) {
    return this.save(actor, category, id, null, (await this.find(category, id)).photoUrl);
  }

  private async find(category: PhotoCategory, id: string): Promise<{ photoUrl: string | null }> {
    const row = category === 'banners' ? await this.prisma.banner.findUnique({ where: { id } }) : await this.prisma.storeItem.findUnique({ where: { id } });
    if (!row) throw new NotFoundException(category === 'banners' ? 'Banner not found.' : 'Store item not found.');
    return row;
  }

  private async save(actor: Actor, category: PhotoCategory, id: string, photoUrl: string | null, old: string | null) {
    const banner = category === 'banners';
    const row = await this.prisma.$transaction(async (db) => {
      const r = banner ? await db.banner.update({ where: { id }, data: { photoUrl } }) : await db.storeItem.update({ where: { id }, data: { photoUrl } });
      await this.audit.log(actor, `${banner ? 'Banner' : 'Store item'} photo ${photoUrl ? 'changed' : 'removed'}`, 'title' in r ? r.title : r.name, null, {}, db);
      return r;
    });
    if (old) await this.erase(old);
    return { id: row.id, photoUrl: row.photoUrl };
  }

  /** Where the file is, or null for links to other websites. */
  private path(link: string) {
    if (!link.startsWith(UPLOADS)) return null;
    const root = uploadDir(), p = resolve(root, link.slice(UPLOADS.length));
    return p.startsWith(root + sep) ? p : null;
  }

  /** Deletes the file behind a link (after its record is gone). */
  async erase(link: string) {
    const p = this.path(link);
    if (p) await unlink(p).catch((e) => { if (e.code !== 'ENOENT') this.log.warn(`Could not delete ${p}: ${e.message}`); });
  }
}
