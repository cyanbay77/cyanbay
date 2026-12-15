import { Injectable, Logger } from '@nestjs/common';

/** One message out. The provider behind it can be swapped without touching the apps. */
export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string): Promise<{ ok: boolean; providerId?: string; error?: string }>;
}

/** Development: prints the message to the server log instead of sending it. */
export class ConsoleSmsProvider implements SmsProvider {
  readonly name = 'console';
  private log = new Logger('SMS');
  readonly outbox: { to: string; text: string; at: Date }[] = []; // read by tests
  async send(to: string, text: string) {
    this.outbox.push({ to, text, at: new Date() });
    this.log.log(`to ${to}: ${text}`);
    return { ok: true, providerId: 'console-' + this.outbox.length };
  }
}

/**
 * Eocean (Pakistan). Sends through Eocean's HTTP API with the registered sender name (e.g. CYANBAY).
 * NOTE: confirm the exact endpoint, parameter names and response format with Eocean's API documentation
 * when the account is opened, and adjust buildRequest()/parseResponse() below. Everything else stays the same.
 */
export class EoceanSmsProvider implements SmsProvider {
  readonly name = 'eocean';
  private log = new Logger('SMS:eocean');
  constructor(private cfg: { url: string; username: string; password: string; sender: string }) {}

  /** Pakistani mobile numbers in international format without "+": 03001234567 -> 923001234567 */
  static toIntl(phone: string): string {
    const d = phone.replace(/\D/g, '');
    if (d.startsWith('92')) return d;
    if (d.startsWith('0')) return '92' + d.slice(1);
    return d;
  }

  buildRequest(to: string, text: string) {
    return {
      url: this.cfg.url,
      init: {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username: this.cfg.username, password: this.cfg.password, sender: this.cfg.sender, receiver: EoceanSmsProvider.toIntl(to), msgdata: text }),
      },
    };
  }

  parseResponse(status: number, body: string) {
    return status >= 200 && status < 300 ? { ok: true, providerId: body.slice(0, 100) } : { ok: false, error: `HTTP ${status}: ${body.slice(0, 200)}` };
  }

  async send(to: string, text: string) {
    if (!this.cfg.url) return { ok: false, error: 'EOCEAN_API_URL is not set' };
    try {
      const { url, init } = this.buildRequest(to, text);
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(15000) });
      const out = this.parseResponse(r.status, await r.text());
      if (!out.ok) this.log.warn(`failed to ${to}: ${out.error}`);
      return out;
    } catch (e: any) {
      this.log.warn(`failed to ${to}: ${e?.message}`);
      return { ok: false, error: String(e?.message || e) };
    }
  }
}

@Injectable()
export class SmsService {
  readonly provider: SmsProvider;
  constructor() {
    this.provider = (process.env.SMS_PROVIDER || 'console') === 'eocean'
      ? new EoceanSmsProvider({ url: process.env.EOCEAN_API_URL || '', username: process.env.EOCEAN_USERNAME || '', password: process.env.EOCEAN_PASSWORD || '', sender: process.env.EOCEAN_SENDER || 'CYANBAY' })
      : new ConsoleSmsProvider();
  }
  send(to: string, text: string) { return this.provider.send(to, text); }
}
