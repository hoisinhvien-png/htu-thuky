// Chạy trên SQLite; đặt TEST_DATABASE_URL để chạy đúng bộ kiểm thử này trên PostgreSQL.
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { SECURITY_HEADERS } from '../services/security-headers.js';
import { account, boot } from './helper.js';

let t;
let me;
const id = crypto.randomUUID();
const SECRET = 'S3cret-Không-Được-Lộ';
const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const site = (extra = {}) => ({ id, name: 'Thử', url: 'https://example.com', description: '', groupId: null, icon: '', color: '#0f5c6e', ...extra });

before(async () => {
  t = await boot(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {});
  if (process.env.TEST_DATABASE_URL) {
    const db = await t.getDb();
    for (const name of ['credentials', 'websites', 'site_groups', 'icons', 'settings', 'sessions', 'login_attempts', 'users']) await db.run(`DELETE FROM ${name}`);
  }
  me = await account(t.crypt);
});
after(() => t.close());

test('chưa xác thực thì không đọc được gì', async () => {
  for (const url of ['/api/websites', `/api/websites/${id}/credential`, '/api/settings', '/api/settings/backup', '/api/auth/keys', `/api/websites/icons/${id}`]) {
    assert.equal((await t.call('GET', url)).status, 401, url);
  }
});

test('thiết lập lần đầu, và không thiết lập đè được', async () => {
  assert.equal((await t.call('GET', '/api/auth/status')).body.initialized, false);
  assert.equal((await t.call('POST', '/api/auth/setup', { ...me.body, kdf: { ...me.body.kdf, memoryKiB: 8 } })).status, 400);
  assert.equal((await t.call('POST', '/api/auth/setup', me.body)).status, 201);
  assert.equal((await t.call('POST', '/api/auth/setup', me.body, { keepJar: '1' })).status, 409);
  const { sites, groups } = (await t.call('GET', '/api/websites')).body;
  assert.equal(sites.length, 9);
  assert.equal(groups.length, 5);
  assert.ok(sites.every((s) => !s.hasCredential));
});

test('mật khẩu được mã hóa, giải mã lại đúng, và không có bản rõ trên đĩa', async () => {
  const key = await t.crypt.importVaultKey(me.raw);
  const credential = await t.crypt.encryptJson(key, { username: 'dung', password: SECRET, note: '' }, `credential:${id}`);
  assert.equal((await t.call('POST', '/api/websites', site({ credential }))).status, 201);
  const saved = (await t.call('GET', `/api/websites/${id}/credential`)).body.credential;
  assert.equal((await t.crypt.decryptJson(key, saved, `credential:${id}`)).password, SECRET);
  await assert.rejects(t.crypt.decryptJson(key, saved, 'credential:website-khac'), 'không tráo được giữa hai website');
  await assert.rejects(t.crypt.decryptJson(key, { ...saved, tag: Buffer.alloc(16).toString('base64') }, `credential:${id}`), 'phát hiện bị sửa');
  const again = await t.crypt.encryptJson(key, { username: 'dung', password: SECRET, note: '' }, `credential:${id}`);
  assert.notEqual(again.iv, credential.iv);
  const dump = JSON.stringify([await (await t.getDb()).all('SELECT * FROM credentials'), await (await t.getDb()).all('SELECT * FROM users')]);
  for (const text of [SECRET, 'mật khẩu chủ', me.body.authKey, me.code]) assert.ok(!dump.includes(text));
  const dbDir = path.join(t.dir, 'database');
  if (fs.existsSync(dbDir)) for (const f of fs.readdirSync(dbDir)) assert.ok(!fs.readFileSync(path.join(dbDir, f)).includes(SECRET), f);
});

test('từ chối bản rõ gửi lên thay cho bản mã', async () => {
  for (const credential of [{ username: 'a', password: 'b' }, 'chuoi', { iv: '', ciphertext: '', tag: '' }]) {
    assert.equal((await t.call('PUT', `/api/websites/${id}`, site({ credential }))).status, 400);
  }
});

test('chặn URL nguy hiểm, SQL injection và ảnh giả', async () => {
  for (const url of ['javascript:alert(1)', 'data:text/html,x', 'file:///c:/', 'https://a:b@example.com']) {
    assert.equal((await t.call('PUT', `/api/websites/${id}`, site({ url }))).status, 400, url);
  }
  assert.equal((await t.call('DELETE', `/api/websites/${encodeURIComponent("' OR 1=1 --")}`)).status, 400);
  const name = "'); DROP TABLE websites; --";
  assert.equal((await t.call('PUT', `/api/websites/${id}`, site({ name }))).status, 200);
  const { sites } = (await t.call('GET', '/api/websites')).body;
  assert.equal(sites.length, 10);
  assert.equal(sites.find((s) => s.id === id).name, name);
  assert.ok(sites.find((s) => s.id === id).hasCredential, 'sửa mà không gửi credential thì giữ nguyên');
  const svg = Buffer.from('<svg onload="alert(1)"/>').toString('base64');
  assert.equal((await t.call('POST', '/api/websites/icons', { data: svg })).status, 400);
});

test('tải logo, thay logo thì ảnh cũ bị xóa', async () => {
  const first = (await t.call('POST', '/api/websites/icons', { data: png })).body.id;
  assert.equal((await t.call('PUT', `/api/websites/${id}`, site({ icon: `up:${first}` }))).status, 200);
  assert.equal((await t.call('GET', `/api/websites/icons/${first}`)).headers.get('content-type'), 'image/png');
  const second = (await t.call('POST', '/api/websites/icons', { data: png })).body.id;
  await t.call('PUT', `/api/websites/${id}`, site({ icon: `up:${second}` }));
  assert.equal((await t.call('GET', `/api/websites/icons/${first}`)).status, 404);
  assert.equal((await t.call('GET', `/api/websites/icons/${second}`)).status, 200);
});

test('sắp xếp, nhóm và cài đặt', async () => {
  const ids = (await t.call('GET', '/api/websites')).body.sites.map((s) => s.id).reverse();
  await t.call('PUT', '/api/websites/order', { ids });
  assert.deepEqual((await t.call('GET', '/api/websites')).body.sites.map((s) => s.id), ids);
  const group = (await t.call('POST', '/api/settings/groups', { name: 'Tạm' })).body.id;
  await t.call('PUT', `/api/websites/${id}`, site({ groupId: group }));
  await t.call('DELETE', `/api/settings/groups/${group}`);
  assert.equal((await t.call('GET', '/api/websites')).body.sites.find((s) => s.id === id).groupId, null);
  assert.equal((await t.call('PUT', '/api/settings', { theme: 'dark' })).body.theme, 'dark');
  assert.equal((await t.call('PUT', '/api/settings', { autoLockMinutes: 9999 })).status, 400);
  assert.equal((await t.call('PUT', '/api/settings', { __proto__x: 1 })).status, 400);
});

test('nhập danh sách shortcut, bỏ qua mục trùng', async () => {
  const items = [{ name: 'Mới', url: 'https://moi.vn/', group: 'Nhóm mới' }, { name: 'ChatGPT', url: 'https://chatgpt.com/' }];
  assert.deepEqual((await t.call('POST', '/api/websites/import', { items })).body, { added: 1, skipped: 1 });
  assert.equal((await t.call('POST', '/api/websites/import', { items: [{ name: 'x', url: 'javascript:1' }] })).status, 400);
});

test('sao lưu, khôi phục; dữ liệu lỗi không làm mất dữ liệu cũ', async () => {
  const logo = (await t.call('POST', '/api/websites/icons', { data: png })).body.id;
  await t.call('PUT', `/api/websites/${id}`, site({ icon: `up:${logo}` }));
  const { data, keys } = (await t.call('GET', '/api/settings/backup')).body;
  assert.ok(!JSON.stringify(data).includes(SECRET));
  assert.ok(keys.kdf && data.sites.find((s) => s.id === id).iconData);
  const bad = structuredClone(data);
  bad.sites.at(-1).url = 'javascript:1';
  assert.equal((await t.call('POST', '/api/settings/restore', bad)).status, 400);
  assert.equal((await t.call('GET', '/api/websites')).body.sites.length, data.sites.length);
  await t.call('DELETE', `/api/websites/${id}`);
  assert.equal((await t.call('GET', `/api/websites/${id}/credential`)).body.credential, null);
  assert.equal((await t.call('POST', '/api/settings/restore', data)).status, 200);
  const key = await t.crypt.importVaultKey(me.raw);
  const saved = (await t.call('GET', `/api/websites/${id}/credential`)).body.credential;
  assert.equal((await t.crypt.decryptJson(key, saved, `credential:${id}`)).password, SECRET);
  const icon = (await t.call('GET', '/api/websites')).body.sites.find((s) => s.id === id).icon;
  assert.equal((await t.call('GET', `/api/websites/icons/${icon.slice(3)}`)).status, 200);
  const file = { format: 'pdp-backup', payload: await t.crypt.encryptJson(key, data, 'backup:1') };
  const stored = await t.call('POST', '/api/settings/backup', file);
  assert.equal(stored.status, 200);
  assert.ok(fs.existsSync(path.join(t.dir, 'backups', stored.body.savedAs)));
});

test('CSRF, Host lạ và tiêu đề bảo mật', async () => {
  assert.equal((await t.call('POST', '/api/auth/logout', {}, { 'X-Portal': '' })).status, 403);
  assert.equal((await t.call('POST', '/api/auth/logout', {}, { Origin: 'https://evil.example' })).status, 403);
  assert.equal((await t.call('GET', '/api/websites')).status, 200, 'phiên vẫn còn');
  const http = await import('node:http');
  const status = await new Promise((resolve) => http.get(`${t.base}/api/auth/status`, { headers: { host: 'evil.example' } }, (r) => { r.resume(); resolve(r.statusCode); }));
  assert.equal(status, 403);
  assert.match((await t.call('GET', '/')).headers.get('content-security-policy'), /default-src 'self'/);
  const vercel = JSON.parse(fs.readFileSync(new URL('../vercel.json', import.meta.url), 'utf8'));
  assert.deepEqual(Object.fromEntries(vercel.headers[0].headers.map((x) => [x.key, x.value])), SECURITY_HEADERS);
  assert.equal((await t.call('GET', '/.env')).status, 404);
  assert.equal((await t.call('GET', '/database/portal.db')).status, 404);
});

test('khôi phục bằng mã, phiên khôi phục không đọc được kho', async () => {
  const oldCookie = t.jar.cookie;
  const res = await t.call('POST', '/api/auth/recover', { recoveryKey: me.recovery.authKey });
  assert.equal(res.status, 200);
  assert.deepEqual(await t.crypt.unwrapKey(me.recovery.kek, res.body.recoveryWrappedKey), me.raw);
  assert.equal((await t.call('GET', '/api/websites')).status, 401);
  const kdf = t.crypt.newKdf();
  const next = await t.crypt.fromPassword('mật khẩu mới hoàn toàn', kdf);
  assert.equal((await t.call('POST', '/api/auth/reset', { next: { kdf, authKey: next.authKey, wrappedKey: await t.crypt.wrapKey(next.kek, me.raw) } })).status, 200);
  assert.equal((await t.call('GET', '/api/websites')).status, 200);
  assert.equal((await t.call('GET', '/api/websites', undefined, { cookie: oldCookie })).status, 401, 'phiên cũ bị đăng xuất');
  assert.equal((await t.call('POST', '/api/auth/login', { authKey: me.body.authKey })).status, 403, 'mật khẩu cũ hết hiệu lực');
  assert.equal((await t.call('POST', '/api/auth/login', { authKey: next.authKey })).status, 200);
  assert.equal((await t.call('POST', '/api/auth/password', { authKey: me.body.authKey, next: {} })).status, 403);
  me.next = next;
});

test('phiên hết hạn khi không hoạt động', async () => {
  const db = await t.getDb();
  await db.run('UPDATE sessions SET expires_at = ?', [Date.now() - 1]);
  assert.equal((await t.call('GET', '/api/websites')).status, 401);
});

test('chống dò: gửi song song vẫn chỉ được 5 lần, sau đó mật khẩu đúng cũng phải chờ', async () => {
  const wrong = Buffer.alloc(32).toString('base64');
  const results = await Promise.all(Array.from({ length: 20 }, () => t.call('POST', '/api/auth/login', { authKey: wrong })));
  assert.equal(results.filter((r) => r.status === 403).length, 5);
  assert.equal(results.filter((r) => r.status === 429).length, 15);
  const blocked = await t.call('POST', '/api/auth/login', { authKey: me.next.authKey });
  assert.equal(blocked.status, 429);
  assert.ok(blocked.body.retryAfter > 0);
  const db = await t.getDb();
  await db.run('UPDATE login_attempts SET locked_until = 0');
  assert.equal((await t.call('POST', '/api/auth/login', { authKey: me.next.authKey })).status, 200);
});
