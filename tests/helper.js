// Khởi động máy chủ thật với thư mục dữ liệu tạm, và dùng lại đúng mã mật mã của trình duyệt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';

export async function boot(env = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-'));
  Object.assign(process.env, { PORTAL_DATA_DIR: dir, ...env });
  globalThis.window = globalThis;
  vm.runInThisContext(fs.readFileSync(new URL('../public/vendor/argon2.umd.min.js', import.meta.url), 'utf8'));
  const { default: app } = await import('../server.js');
  const crypt = await import('../public/js/crypto.js');
  const { getDb } = await import('../database/db.js');
  const server = await new Promise((resolve) => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = (jar = { cookie: '' }) => ({ jar, call: async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method, redirect: 'manual', body: body && JSON.stringify(body),
      headers: { 'X-Portal': '1', 'Content-Type': 'application/json', cookie: [jar.cookie, jar.oauth].filter(Boolean).join('; '), ...headers },
    });
    for (const set of res.headers.getSetCookie()) {
      if (/portal_session|__Host-portal=/.test(set)) jar.cookie = set.split(';')[0];
      else if (!set.includes('Expires=Thu, 01 Jan 1970')) jar.oauth = set.split(';')[0];
    }
  
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, body: json, text, headers: res.headers };
  } });
  const { jar, call } = client();
  return { dir, base, client, jar, call, crypt, getDb, close: async () => { server.close(); server.closeAllConnections(); await (await getDb()).close(); } };
}

export async function account(crypt, username, password = 'mật khẩu rất dài của tôi') {
  const raw = crypt.newVaultKey();
  const kdf = crypt.newKdf();
  const main = await crypt.fromPassword(password, kdf);
  const code = crypt.newRecoveryCode();
  const recovery = await crypt.fromRecoveryCode(code);
  return {
    raw, code, main, recovery, username,
    body: {
      username, displayName: `Người ${username}`, email: `${username}@example.com`,
      kdf, authKey: main.authKey, wrappedKey: await crypt.wrapKey(main.kek, raw),
      recoveryKey: recovery.authKey, recoveryWrappedKey: await crypt.wrapKey(recovery.kek, raw),
    },
  };
}
