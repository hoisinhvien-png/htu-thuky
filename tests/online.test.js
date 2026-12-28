import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { account, boot } from './helper.js';

// Chế độ trực tuyến: chỉ chạy khi có PostgreSQL để thử.
const url = process.env.TEST_DATABASE_URL;
let t;
before(async () => { if (url) t = await boot({ DATABASE_URL: url.replace(/\/[^/?]+(\?|$)/, '/portal_online$1'), ONLINE_MODE: '1' }); });
after(() => t?.close());

test('trực tuyến: cookie có Secure và HttpOnly', { skip: !url }, async () => {
  await (await t.getDb()).run('DELETE FROM users');
  const ok = await t.call('POST', '/api/auth/register', (await account(t.crypt, 'online')).body);
  assert.equal(ok.status, 201);
  assert.match(ok.headers.get('set-cookie'), /^__Host-portal=.*HttpOnly.*Secure.*SameSite=Strict/);
  assert.ok(ok.headers.get('strict-transport-security'));
});
