import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { account, boot } from './helper.js';

// Chế độ trực tuyến: chỉ chạy khi có PostgreSQL để thử.
const url = process.env.TEST_DATABASE_URL;
let t;
before(async () => { if (url) t = await boot({ DATABASE_URL: url.replace(/\/[^/?]+(\?|$)/, '/portal_online$1'), ONLINE_MODE: '1', SETUP_CODE: 'ma-thiet-lap-du-dai-123' }); });
after(() => t?.close());

test('trực tuyến: phải có mã thiết lập, cookie có Secure', { skip: !url }, async () => {
  const me = await account(t.crypt);
  assert.equal((await t.call('GET', '/api/auth/status')).body.needsSetupCode, true);
  assert.equal((await t.call('POST', '/api/auth/setup', me.body)).status, 403);
  const ok = await t.call('POST', '/api/auth/setup', { ...me.body, setupCode: 'ma-thiet-lap-du-dai-123' });
  assert.equal(ok.status, 201);
  assert.match(ok.headers.get('set-cookie'), /^__Host-portal=.*HttpOnly.*Secure.*SameSite=Strict/);
  assert.ok(ok.headers.get('strict-transport-security'));
});
