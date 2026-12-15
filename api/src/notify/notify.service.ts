import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { GoogleAuth } from 'google-auth-library';
import { Db, PrismaService } from '../common/prisma.service';

/**
 * Customer alerts. notify() writes the alert (inside the caller's database transaction, so it only exists if the entry does);
 * a background sweep sends unsent alerts as push notifications through Firebase Cloud Messaging every 15 seconds.
 * Push is on when FCM_SERVICE_ACCOUNT holds the Firebase service-account JSON; otherwise alerts are only shown in the app.
 */
@Injectable()
export class NotifyService implements OnModuleInit, OnModuleDestroy {
  private log = new Logger('Push');
  private timer?: NodeJS.Timeout;
  private auth?: GoogleAuth;
  private projectId?: string;
  readonly sent: { token: string; title: string; body: string }[] = []; // read by tests when push is simulated

  constructor(private prisma: PrismaService) {
    const raw = process.env.FCM_SERVICE_ACCOUNT;
    if (raw) {
      try { const creds = JSON.parse(raw); this.projectId = creds.project_id; this.auth = new GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/firebase.messaging'] }); }
      catch { this.log.warn('FCM_SERVICE_ACCOUNT is not valid JSON; push is off.'); }
    }
  }

  onModuleInit() { if (process.env.NODE_ENV !== 'test') this.timer = setInterval(() => this.sweep().catch((e) => this.log.warn(e?.message)), 15_000); }
  onModuleDestroy() { if (this.timer) clearInterval(this.timer); }

  notify(customerId: string, kind: string, text: string, db: Db = this.prisma) {
    return db.notification.create({ data: { customerId, kind, text } });
  }

  async registerDevice(subjectType: 'customer' | 'staff', subjectId: string, token: string, platform = 'android') {
    await this.prisma.deviceToken.upsert({ where: { token }, update: { subjectType, subjectId, platform }, create: { subjectType, subjectId, token, platform } });
    return { ok: true };
  }

  /** Sends alerts not yet pushed (last 2 days only). */
  async sweep() {
    const rows = await this.prisma.notification.findMany({ where: { pushedAt: null, createdAt: { gte: new Date(Date.now() - 2 * 864e5) } }, take: 200, orderBy: { createdAt: 'asc' } });
    for (const n of rows) {
      const tokens = await this.prisma.deviceToken.findMany({ where: { subjectType: 'customer', subjectId: n.customerId } });
      for (const t of tokens) await this.push(t.token, 'Cyan Bay', n.text);
      await this.prisma.notification.update({ where: { id: n.id }, data: { pushedAt: new Date() } });
    }
    return rows.length;
  }

  private async push(token: string, title: string, body: string) {
    if (!this.auth || !this.projectId) { this.sent.push({ token, title, body }); return; }
    try {
      const client = await this.auth.getClient();
      const r = await client.request({ url: `https://fcm.googleapis.com/v1/projects/${this.projectId}/messages:send`, method: 'POST', data: { message: { token, notification: { title, body }, android: { priority: 'high' } } } });
      if (r.status >= 300) this.log.warn(`push failed ${r.status}`);
    } catch (e: any) {
      const status = e?.response?.status;
      if (status === 404 || status === 400) await this.prisma.deviceToken.deleteMany({ where: { token } }); // the app was uninstalled
      else this.log.warn(`push failed: ${e?.message}`);
    }
  }
}
