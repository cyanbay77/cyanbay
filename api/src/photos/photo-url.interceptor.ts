import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { map } from 'rxjs';
import { UPLOADS } from './photos.service';

/**
 * Turns the half link from the database (/uploads/...) into a full one: PUBLIC_URL + half link.
 * Without PUBLIC_URL (development) it uses the address the app itself called, so the emulator, a phone and the browser all work.
 * Links to other websites stay as they are.
 */
@Injectable()
export class PhotoUrlInterceptor implements NestInterceptor {
  intercept(ctx: ExecutionContext, next: CallHandler) {
    const req = ctx.switchToHttp().getRequest();
    const base = (process.env.PUBLIC_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
    return next.handle().pipe(map((body) => full(body, base)));
  }
}

function full(v: any, base: string): any {
  if (Array.isArray(v)) return v.map((x) => full(x, base));
  if (!v || typeof v !== 'object') return v;
  const out = { ...v };
  if (typeof out.photoUrl === 'string' && out.photoUrl.startsWith(UPLOADS)) out.photoUrl = base + out.photoUrl;
  for (const k of ['items', 'banners']) if (Array.isArray(out[k])) out[k] = full(out[k], base);
  return out;
}
