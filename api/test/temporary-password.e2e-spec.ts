// Temporary customer passwords: the owner adds or resets a customer without SMS, the customer chooses their own.
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'postgresql://cyanbay:cyanbay@localhost:5432/cyanbay_test';
process.env.SMS_PROVIDER = 'console';
process.env.JWT_SECRET = 'test-secret';

import { Test } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import * as argon2 from 'argon2';
import { AppModule } from '../src/app.module';
import { resetDb } from './reset-db';
import { configure } from '../src/main';
import { PrismaService } from '../src/common/prisma.service';

describe('Temporary customer passwords', () => {
  let app: INestApplication; let http: any; let prisma: PrismaService;
  let owner: string, admin: string, id: string, temp: string;
  const phone = '03481112222';
  const auth = (t: string) => ({ Authorization: 'Bearer ' + t });
  const login = (password: string, p = phone) => http.post('/auth/customer/login').send({ phone: p, password });
  const first = (temporaryPassword: string, newPassword: string) => http.post('/auth/customer/first-password').send({ phone, temporaryPassword, newPassword });
  async function staff(p: string, role: any) {
    const passwordHash = await argon2.hash('pass-123');
    await prisma.user.upsert({ where: { phone: p }, update: { passwordHash, mustSetPassword: false }, create: { phone: p, name: role, role, passwordHash, mustSetPassword: false } });
    return (await http.post('/auth/staff/login').send({ phone: p, password: 'pass-123' }).expect(200)).body.accessToken;
  }

  beforeAll(async () => {
    resetDb();
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = configure(mod.createNestApplication()); await app.init();
    http = request(app.getHttpServer()); prisma = app.get(PrismaService);
    owner = await staff('03000000000', 'OWNER'); admin = await staff('03001112222', 'ADMIN');
  });
  afterAll(async () => app && app.close());

  it('owner adds a customer: temporary password once, no hash, no SMS, nothing secret in the audit log', async () => {
    const r = await http.post('/customers').set(auth(owner)).send({ name: 'Temp User', phone, areaId: 'A' }).expect(201);
    id = r.body.id; temp = r.body.temporaryPassword;
    expect(temp).toMatch(/^[a-z2-9]{8}$/);
    expect(r.body.passwordHash).toBeUndefined();
    expect(await prisma.otpCode.count({ where: { phone } })).toBe(0);
    const c = await http.get('/customers/' + id).set(auth(owner)).expect(200);
    expect(c.body.signIn.state).toBe('temporary');
    expect(JSON.stringify(c.body)).not.toContain(temp);
    expect(JSON.stringify((await http.get('/audit').set(auth(owner))).body)).not.toContain(temp);
  });

  it('the temporary password gives no session, only the right to choose a password', async () => {
    await login('wrong-one').expect(401);
    const r = await login(temp).expect(403);
    expect(r.body.error).toBe('CHANGE_PASSWORD');
    expect(r.body.accessToken).toBeUndefined();
    await first('wrong-one', 'my-own-1').expect(401);
    await first(temp, 'short').expect(400);
    await first(temp, temp).expect(400);
    const ok = await first(temp, 'my-own-1').expect(200);
    await http.get('/me/account').set(auth(ok.body.accessToken)).expect(200);
    await login(temp).expect(401);
    await first(temp, 'my-own-2').expect(401); // used
    await login('my-own-1').expect(200);
    expect((await http.get('/customers/' + id).set(auth(owner))).body.signIn.state).toBe('set');
  });

  it('change with the current password signs out other devices and keeps this one', async () => {
    const other = (await login('my-own-1').expect(200)).body, me = (await login('my-own-1').expect(200)).body;
    await http.post('/auth/password').set(auth(me.accessToken)).send({ currentPassword: 'nope', newPassword: 'my-own-3' }).expect(400);
    const r = await http.post('/auth/password').set(auth(me.accessToken)).send({ currentPassword: 'my-own-1', newPassword: 'my-own-3' }).expect(200);
    await http.post('/auth/refresh').send({ refreshToken: other.refreshToken }).expect(401);
    await http.post('/auth/refresh').send({ refreshToken: r.body.refreshToken }).expect(200);
    await login('my-own-3').expect(200);
  });

  it('only the owner resets; the old password and sessions stop; it expires', async () => {
    const s = (await login('my-own-3').expect(200)).body;
    const next = (await http.post('/auth/refresh').send({ refreshToken: s.refreshToken }).expect(200)).body;
    await http.post(`/customers/${id}/temporary-password`).set(auth(admin)).expect(403);
    await http.post(`/customers/${id}/temporary-password`).set(auth(s.accessToken)).expect(403);
    const t = (await http.post(`/customers/${id}/temporary-password`).set(auth(owner)).expect(201)).body.temporaryPassword;
    await login('my-own-3').expect(401);
    await http.post('/auth/refresh').send({ refreshToken: s.refreshToken }).expect(401); // used a moment ago, but the reset ends it
    await http.post('/auth/refresh').send({ refreshToken: next.refreshToken }).expect(401);
    await prisma.customer.update({ where: { id }, data: { tempPasswordUntil: new Date(Date.now() - 1000) } });
    expect((await login(t).expect(403)).body.error).toBe('TEMP_PASSWORD_EXPIRED');
    await first(t, 'my-own-4').expect(403);
  });

  it("the admin's customer gets none until the owner creates one; a rejected one never", async () => {
    const r = await http.post('/customers').set(auth(admin)).send({ name: 'By Admin', phone: '03483334444', areaId: 'A' }).expect(201);
    expect(r.body.temporaryPassword).toBeUndefined();
    expect((await login('x', '03483334444').expect(403)).body.error).toBe('SET_PASSWORD');
    const rej = await http.post(`/customers/${r.body.id}/reject`).set(auth(owner)).send({ reason: 'Not in our area' }).expect(201);
    expect(rej.body.passwordHash).toBeUndefined();
    await http.post(`/customers/${r.body.id}/temporary-password`).set(auth(owner)).expect(400);
  });
});
