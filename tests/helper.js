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
  const jar = { cookie: '' };
  const call = async (method, url, body, headers = {}) => {
    const res = await fetch(base + url, {
      method, body: body && JSON.stringify(body),
      headers: { 'X-Portal': '1', 'Content-Type': 'application/json', cookie: jar.cookie, ...headers },
    });
    const set = res.headers.get('set-cookie');
    if (set && !headers.keepJar) jar.cookie = set.split(';')[0];
    const text = await res.text();
    let json;
    try { json = JSON.parse(text); } catch { json = null; }
    return { status: res.status, body: json, text, headers: res.headers };
  };
  return { dir, base, jar, call, crypt, getDb, close: async () => { server.close(); server.closeAllConnections(); await (await getDb()).close(); } };
}

export async function account(crypt, password = 'mật khẩu chủ rất dài') {
  const raw = crypt.newVaultKey();
  const kdf = crypt.newKdf();
  const main = await crypt.fromPassword(password, kdf);
  const code = crypt.newRecoveryCode();
  const recovery = await crypt.fromRecoveryCode(code);
  return {
    raw, code, main, recovery,
    body: {
      kdf, authKey: main.authKey, wrappedKey: await crypt.wrapKey(main.kek, raw),
      recoveryKey: recovery.authKey, recoveryWrappedKey: await crypt.wrapKey(recovery.kek, raw),
    },
  };
}
