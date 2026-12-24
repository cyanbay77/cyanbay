// Photos of store items and banners: upload, change, remove, who may do it, and the links the apps get.
import { mkdtempSync, existsSync, readdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://cyanbay:cyanbay@localhost:5432/cyanbay_test';
process.env.SMS_PROVIDER = 'console';
process.env.JWT_SECRET = 'test-secret';
process.env.UPLOAD_DIR = mkdtempSync(join(tmpdir(), 'cb-photos-'));
process.env.PUBLIC_URL = '';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { AppModule } from '../src/app.module';
import { resetDb } from './reset-db';
import { configure } from '../src/main';
import { PrismaService } from '../src/common/prisma.service';
import { todayPk } from '../src/common/dates';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

describe('Photos', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  const dir = process.env.UPLOAD_DIR!;
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const tok: Record<string, string> = {};
  const file = (half: string) => join(dir, half.replace('/uploads/', ''));
  async function staff(key: string, phone: string, role: any) {
    const passwordHash = await argon2.hash('pass-123');
    await prisma.user.upsert({ where: { phone }, update: { passwordHash, mustSetPassword: false }, create: { phone, name: key, role, branchId: 'MC', passwordHash, mustSetPassword: false } });
    tok[key] = (await http.post('/auth/staff/login').send({ phone, password: 'pass-123' }).expect(200)).body.accessToken;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    await staff('owner', '03000000000', 'OWNER'); await staff('admin', '03301112222', 'ADMIN'); await staff('rep', '03303334444', 'BRANCH_REP');
    const c = await http.post('/customers').set(auth(tok.owner)).send({ name: 'App User', phone: '03471112222', areaId: 'A' }).expect(201);
    await prisma.customer.update({ where: { id: c.body.id }, data: { passwordHash: await argon2.hash('cust-123'), mustSetPassword: false } });
    tok.cust = (await http.post('/auth/customer/login').send({ phone: '03471112222', password: 'cust-123' }).expect(200)).body.accessToken;
  });
  afterAll(async () => { if (app) await app.close(); rmSync(dir, { recursive: true, force: true }); });

  it('store item: half link saved, full link in every app, file opens without sign-in; change deletes the old file; remove clears it', async () => {
    const { id } = (await http.post('/store/items').set(auth(tok.owner)).send({ name: 'Stand', cashPrice: 100 }).expect(201)).body;
    await http.post(`/store/items/${id}/photo`).set(auth(tok.owner)).attach('photo', PNG, 'my photo.png').expect(201);
    const first = (await prisma.storeItem.findUniqueOrThrow({ where: { id } })).photoUrl!;
    expect(first).toMatch(new RegExp(`^/uploads/shop-items/${id}/[0-9a-f]{16}\\.png$`));
    expect(existsSync(file(first))).toBe(true);

    for (const [who, path] of [['cust', '/me/store/items'], ['owner', '/store/items'], ['rep', '/branch/store']]) {
      const b = (await http.get(path).set(auth(tok[who])).set('Host', 'shop.test:3000').expect(200)).body;
      expect((b.items ?? b).find((x: any) => x.id === id).photoUrl).toBe('http://shop.test:3000' + first);
    }
    process.env.PUBLIC_URL = 'https://api.example.com/';
    expect((await http.get('/me/store/items').set(auth(tok.cust)).expect(200)).body[0].photoUrl).toBe('https://api.example.com' + first);
    process.env.PUBLIC_URL = '';
    const pic = await http.get(first).expect(200).expect('Content-Type', 'image/png').expect('X-Content-Type-Options', 'nosniff');
    expect(pic.body.equals(PNG)).toBe(true);

    await http.post(`/store/items/${id}/photo`).set(auth(tok.owner)).attach('photo', PNG, 'b.png').expect(201);
    const second = (await prisma.storeItem.findUniqueOrThrow({ where: { id } })).photoUrl!;
    expect(second).not.toBe(first);
    expect(existsSync(file(first))).toBe(false);

    await http.patch('/store/items/' + id).set(auth(tok.owner)).send({ name: 'Steel stand' }).expect(200);
    expect((await prisma.storeItem.findUniqueOrThrow({ where: { id } })).photoUrl).toBe(second); // editing keeps the photo
    await http.delete(`/store/items/${id}/photo`).set(auth(tok.owner)).expect(200);
    expect((await prisma.storeItem.findUniqueOrThrow({ where: { id } })).photoUrl).toBeNull();
    expect(existsSync(file(second))).toBe(false);
  });

  it('banner: saved in banners/ and shown on the customer home screen; links to other websites still work', async () => {
    const { id } = (await http.post('/banners').set(auth(tok.owner)).send({ title: 'Offer', message: 'x', type: 'offer', startDate: todayPk(), endDate: todayPk() }).expect(201)).body;
    await http.post(`/banners/${id}/photo`).set(auth(tok.owner)).attach('photo', PNG, 'b.png').expect(201);
    const url = (await http.get('/me/home').set(auth(tok.cust)).expect(200)).body.banners[0].photoUrl;
    expect(url).toMatch(new RegExp(`^http://[^/]+/uploads/banners/${id}/[0-9a-f]{16}\\.png$`));
    expect((await http.get('/banners').set(auth(tok.admin)).expect(200)).body[0]).toMatchObject({ photoUrl: expect.stringContaining('/uploads/banners/'), startDate: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) });
    await prisma.banner.update({ where: { id }, data: { photoUrl: 'https://other.site/a.jpg' } });
    expect((await http.get('/me/home').set(auth(tok.cust)).expect(200)).body.banners[0].photoUrl).toBe('https://other.site/a.jpg');
  });

  it('refuses: not the owner, not a picture, too big, no file, unknown record', async () => {
    const { id } = (await http.post('/store/items').set(auth(tok.owner)).send({ name: 'Cap' }).expect(201)).body;
    const send = (who: string, buf: Buffer, to = id) => http.post(`/store/items/${to}/photo`).set(auth(tok[who])).attach('photo', buf, 'x.png');
    for (const who of ['admin', 'rep', 'cust']) await send(who, PNG).expect(403);
    await send('owner', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>')).expect(400);
    await send('owner', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)])).expect(413);
    await http.post(`/store/items/${id}/photo`).set(auth(tok.owner)).expect(400);
    await send('owner', PNG, '00000000-0000-4000-8000-000000000000').expect(404);
    await send('owner', PNG, '..%2F..%2Fx').expect(400);
    expect(existsSync(join(dir, 'shop-items', id))).toBe(false);
    expect(readdirSync(dir).sort()).toEqual(['banners', 'shop-items']);
    await http.get('/uploads/..%2F..%2Fpackage.json').expect((r: any) => { if (r.status === 200) throw new Error('left the uploads folder'); });
  });
});
