// Đăng nhập Google với máy chủ Google giả lập.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { account, boot } from './helper.js';

let t;
let claims;
const realFetch = globalThis.fetch;
before(async () => {
  t = await boot({ GOOGLE_CLIENT_ID: 'app-id', GOOGLE_CLIENT_SECRET: 'app-secret' });
  globalThis.fetch = async (url, options) => {
    if (url !== 'https://oauth2.googleapis.com/token') return realFetch(url, options);
    assert.equal(options.body.get('client_secret'), 'app-secret');
    assert.ok(options.body.get('code_verifier'));
    return Response.json({ id_token: `x.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.x` });
  };
});
after(() => { globalThis.fetch = realFetch; return t.close(); });

async function signIn(client, extra = {}, path = '/api/auth/google') {
  const start = await client.call('GET', path);
  const url = new URL(start.headers.get('location'));
  claims = {
    iss: 'https://accounts.google.com', aud: 'app-id', exp: Date.now() / 1000 + 60, nonce: url.searchParams.get('nonce'),
    sub: '111', email: 'Mai.Le@gmail.com', email_verified: true, name: 'Mai Lê', ...extra,
  };
  const callback = `/api/auth/google/callback?code=c&state=${url.searchParams.get('state')}`;
  return { callback, res: await client.call('GET', callback) };
}
const where = (res) => res.headers.get('location');

test('lần đầu tạo tài khoản, lần sau vào đúng tài khoản đó', async () => {
  const mai = t.client();
  assert.equal(where((await signIn(mai)).res), '/index.html');
  const { user, google } = (await mai.call('GET', '/api/auth/status')).body;
  assert.equal(google, true);
  assert.deepEqual([user.username, user.email, user.hasVault, user.hasGoogle], ['mai.le', 'mai.le@gmail.com', false, true]);
  assert.equal((await mai.call('GET', '/api/websites')).body.sites.length, 11);
  assert.equal((await mai.call('DELETE', '/api/auth/google')).status, 409, 'chưa có mật khẩu thì không gỡ được');
  const again = t.client();
  await signIn(again, { email: 'doi-email@gmail.com' });
  assert.equal((await again.call('GET', '/api/auth/status')).body.user.id, user.id);
  const vault = await account(t.crypt, 'x');
  assert.equal((await mai.call('POST', '/api/auth/vault', vault.body)).status, 201);
  assert.equal((await mai.call('POST', '/api/auth/vault', vault.body)).status, 409, 'không tạo đè kho');
  assert.equal((await t.client().call('POST', '/api/auth/login', { identifier: 'mai.le', authKey: vault.body.authKey })).status, 200);
});

test('state sai, dùng lại, hoặc token không hợp lệ đều bị từ chối', async () => {
  const c = t.client();
  const { callback } = await signIn(c, { sub: '222', email: 'b@gmail.com' });
  assert.match(where(await c.call('GET', callback)), /google=failed/, 'state chỉ dùng một lần');
  assert.match(where(await t.client().call('GET', callback)), /google=failed/, 'trình duyệt khác không dùng được');
  for (const bad of [{ aud: 'khac' }, { nonce: 'sai' }, { exp: 1 }, { email_verified: false }, { iss: 'https://evil.example' }]) {
    const x = t.client();
    assert.match(where((await signIn(x, { sub: '333', email: 'c@gmail.com', ...bad })).res), /google=failed/);
    assert.equal((await x.call('GET', '/api/auth/status')).body.user, null);
  }
});

test('không tự chiếm tài khoản có sẵn cùng email; liên kết từ bên trong thì được', async () => {
  const an = t.client();
  await an.call('POST', '/api/auth/register', (await account(t.crypt, 'anh')).body);
  const outsider = t.client();
  assert.match(where((await signIn(outsider, { sub: '444', email: 'anh@example.com' })).res), /google=exists/);
  assert.equal((await outsider.call('GET', '/api/auth/status')).body.user, null);
  assert.match(where((await signIn(an, { sub: '444' }, '/api/auth/google?link=1')).res), /google=linked/);
  assert.equal((await an.call('GET', '/api/auth/status')).body.user.hasGoogle, true);
  assert.match(where((await signIn(an, { sub: '111' }, '/api/auth/google?link=1')).res), /google=used/);
  assert.equal(where(await t.client().call('GET', '/api/auth/google?link=1')), '/index.html');
});
