// Nâng cấp từ phiên bản một người dùng: dữ liệu cũ phải còn nguyên dưới tài khoản "admin".
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

const OLD = `
CREATE TABLE users (id INTEGER PRIMARY KEY CHECK (id = 1), kdf TEXT NOT NULL, auth_hash TEXT NOT NULL, wrapped_key TEXT NOT NULL, recovery_hash TEXT NOT NULL, recovery_wrapped_key TEXT NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL);
CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, scope TEXT NOT NULL, created_at BIGINT NOT NULL, expires_at BIGINT NOT NULL);
CREATE TABLE login_attempts (attempt_key TEXT PRIMARY KEY, fails INTEGER NOT NULL, last_at BIGINT NOT NULL, locked_until BIGINT NOT NULL);
CREATE TABLE site_groups (id TEXT PRIMARY KEY, name TEXT NOT NULL, position INTEGER NOT NULL);
CREATE TABLE websites (id TEXT PRIMARY KEY, name TEXT NOT NULL, url TEXT NOT NULL, description TEXT NOT NULL, group_id TEXT REFERENCES site_groups(id) ON DELETE SET NULL, icon TEXT NOT NULL, color TEXT NOT NULL, position INTEGER NOT NULL, created_at BIGINT NOT NULL, updated_at BIGINT NOT NULL);
CREATE TABLE credentials (website_id TEXT PRIMARY KEY REFERENCES websites(id) ON DELETE CASCADE, iv TEXT NOT NULL, ciphertext TEXT NOT NULL, tag TEXT NOT NULL, updated_at BIGINT NOT NULL);
CREATE TABLE icons (id TEXT PRIMARY KEY, mime TEXT NOT NULL, data TEXT);
CREATE TABLE settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
INSERT INTO users VALUES (1, '{}', 'h', 'w', 'rh', 'rw', 1, 2);
INSERT INTO site_groups VALUES ('g1', 'Nhóm', 0);
INSERT INTO websites VALUES ('w1', 'Trang', 'https://a.vn/', '', 'g1', '', '#000000', 0, 1, 2);
INSERT INTO credentials VALUES ('w1', 'iv', 'ct', 'tag', 3);
INSERT INTO icons VALUES ('i1', 'image/png', NULL);
INSERT INTO settings VALUES ('theme', '"dark"');`;

async function check(getDb) {
  const db = await getDb();
  const user = await db.get('SELECT * FROM users');
  assert.deepEqual([user.username, user.auth_hash, user.recovery_wrapped_key], ['admin', 'h', 'rw']);
  const row = await db.get('SELECT w.user_id, w.group_id, c.ciphertext FROM websites w JOIN credentials c ON c.website_id = w.id');
  assert.deepEqual({ ...row }, { user_id: user.id, group_id: 'g1', ciphertext: 'ct' });
  assert.equal((await db.get('SELECT value FROM settings WHERE user_id = ?', [user.id])).value, '"dark"');
  await db.run('DELETE FROM users');
  assert.equal(await db.get('SELECT * FROM credentials'), undefined, 'xóa tài khoản thì xóa hết dữ liệu');
  await db.close();
}

const pgUrl = process.env.TEST_DATABASE_URL;
test('nâng cấp dữ liệu cũ', async () => {
  if (pgUrl) {
    process.env.DATABASE_URL = pgUrl.replace(/\/[^/?]+(\?|$)/, '/portal_old$1');
    const { default: pg } = await import('pg');
    const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
    await client.connect();
    await client.query(`DROP SCHEMA IF EXISTS portal CASCADE; CREATE SCHEMA portal; SET search_path = portal; ${OLD}`);
    await client.end();
  } else {
    process.env.PORTAL_DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'portal-old-'));
    fs.mkdirSync(path.join(process.env.PORTAL_DATA_DIR, 'database'));
    const db = new DatabaseSync(path.join(process.env.PORTAL_DATA_DIR, 'database', 'portal.db'));
    db.exec(OLD);
    db.close();
  }
  await check((await import('../database/db.js')).getDb);
});
