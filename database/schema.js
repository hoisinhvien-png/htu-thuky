// Cấu trúc bảng dùng chung cho SQLite và PostgreSQL, chia thành các bước nâng cấp.
// Mỗi bước chỉ chạy một lần và được ghi lại trong bảng migrations.
import crypto from 'node:crypto';
import secretary from './secretary-schema.js';

const ACCOUNT_TABLES = [
  `CREATE TABLE users (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    email TEXT UNIQUE,
    display_name TEXT NOT NULL,
    google_sub TEXT UNIQUE,
    kdf TEXT,
    auth_hash TEXT,
    wrapped_key TEXT,
    recovery_hash TEXT,
    recovery_wrapped_key TEXT,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE sessions (
    token_hash TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    scope TEXT NOT NULL,
    created_at BIGINT NOT NULL,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE oauth_states (
    state_hash TEXT PRIMARY KEY,
    verifier TEXT NOT NULL,
    nonce TEXT NOT NULL,
    link_user_id TEXT REFERENCES users(id) ON DELETE CASCADE,
    expires_at BIGINT NOT NULL
  )`,
  `CREATE TABLE login_attempts (
    attempt_key TEXT PRIMARY KEY,
    fails INTEGER NOT NULL,
    last_at BIGINT NOT NULL,
    locked_until BIGINT NOT NULL
  )`,
  `CREATE TABLE server_secrets (
    name TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE site_groups (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    position INTEGER NOT NULL
  )`,
  `CREATE TABLE websites (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    url TEXT NOT NULL,
    description TEXT NOT NULL,
    group_id TEXT REFERENCES site_groups(id) ON DELETE SET NULL,
    icon TEXT NOT NULL,
    color TEXT NOT NULL,
    position INTEGER NOT NULL,
    created_at BIGINT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE credentials (
    website_id TEXT PRIMARY KEY REFERENCES websites(id) ON DELETE CASCADE,
    iv TEXT NOT NULL,
    ciphertext TEXT NOT NULL,
    tag TEXT NOT NULL,
    updated_at BIGINT NOT NULL
  )`,
  `CREATE TABLE icons (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    mime TEXT NOT NULL,
    data TEXT
  )`,
  `CREATE TABLE settings (
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (user_id, name)
  )`,
  'CREATE INDEX idx_sessions_user ON sessions (user_id)',
  'CREATE INDEX idx_groups_user ON site_groups (user_id)',
  'CREATE INDEX idx_websites_user ON websites (user_id)',
  'CREATE INDEX idx_icons_user ON icons (user_id)',
];

// Phiên bản đầu chỉ có một người dùng. Dữ liệu cũ, nếu có, trở thành tài khoản "admin"
// với mật khẩu là mật khẩu chủ cũ.
const V1_TABLES = ['credentials', 'websites', 'site_groups', 'icons', 'settings', 'sessions', 'login_attempts', 'users'];

async function accounts(t, tableExists) {
  const old = await tableExists('users');
  if (old) for (const name of V1_TABLES) await t.run(`ALTER TABLE ${name} RENAME TO ${name}_v1`);
  for (const sql of ACCOUNT_TABLES) await t.run(sql);
  if (!old) return;
  if (await t.get('SELECT id FROM users_v1')) {
    const id = crypto.randomUUID();
    await t.run(
      `INSERT INTO users (id, username, display_name, kdf, auth_hash, wrapped_key, recovery_hash, recovery_wrapped_key, created_at, updated_at)
       SELECT CAST(? AS TEXT), 'admin', 'Quản trị', kdf, auth_hash, wrapped_key, recovery_hash, recovery_wrapped_key, created_at, updated_at FROM users_v1`, [id]);
    await t.run('INSERT INTO site_groups (id, user_id, name, position) SELECT id, CAST(? AS TEXT), name, position FROM site_groups_v1', [id]);
    await t.run(
      `INSERT INTO websites (id, user_id, name, url, description, group_id, icon, color, position, created_at, updated_at)
       SELECT id, CAST(? AS TEXT), name, url, description, group_id, icon, color, position, created_at, updated_at FROM websites_v1`, [id]);
    await t.run('INSERT INTO credentials (website_id, iv, ciphertext, tag, updated_at) SELECT website_id, iv, ciphertext, tag, updated_at FROM credentials_v1');
    await t.run('INSERT INTO icons (id, user_id, mime, data) SELECT id, CAST(? AS TEXT), mime, data FROM icons_v1', [id]);
    await t.run('INSERT INTO settings (user_id, name, value) SELECT CAST(? AS TEXT), name, value FROM settings_v1', [id]);
  }
  for (const name of V1_TABLES) await t.run(`DROP TABLE ${name}_v1`);
}

export async function migrate(t, tableExists) {
  await t.run('CREATE TABLE IF NOT EXISTS migrations (id TEXT PRIMARY KEY, applied_at BIGINT NOT NULL)');
  const applied = new Set((await t.all('SELECT id FROM migrations')).map((r) => r.id));
  for (const { id, up } of [{ id: 'accounts-001', up: accounts }, ...secretary]) {
    if (applied.has(id)) continue;
    await up(t, tableExists);
    await t.run('INSERT INTO migrations (id, applied_at) VALUES (?, ?)', [id, Date.now()]);
  }
}
