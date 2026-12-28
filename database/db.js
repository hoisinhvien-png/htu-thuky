// Lớp truy cập dữ liệu: SQLite trên máy cá nhân, PostgreSQL khi có DATABASE_URL.
// Mọi câu lệnh đều truyền tham số qua dấu "?" nên dữ liệu không bao giờ được ghép vào SQL.
import fs from 'node:fs';
import path from 'node:path';
import { config } from '../services/config.js';
import { AppError } from '../services/errors.js';
import { migrate } from './schema.js';

async function openSqlite() {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = path.join(config.dataDir, 'database');
  fs.mkdirSync(dir, { recursive: true });
  const db = new DatabaseSync(path.join(dir, 'portal.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON;');

  const direct = {
    all: async (sql, params = []) => db.prepare(sql).all(...params),
    get: async (sql, params = []) => db.prepare(sql).get(...params),
    run: async (sql, params = []) => db.prepare(sql).run(...params).changes,
  };
  // Xếp hàng để một yêu cầu khác không chen vào giữa giao dịch đang chạy.
  let queue = Promise.resolve();
  const enqueue = (job) => {
    const result = queue.then(job);
    queue = result.catch(() => {});
    return result;
  };
  const store = {
    kind: 'sqlite',
    all: (s, p) => enqueue(() => direct.all(s, p)),
    get: (s, p) => enqueue(() => direct.get(s, p)),
    run: (s, p) => enqueue(() => direct.run(s, p)),
    tx: (fn) => enqueue(async () => {
      db.exec('BEGIN IMMEDIATE');
      try {
        const result = await fn(direct);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    }),
    close: async () => db.close(),
  };
  await store.tx((t) => migrate(t, (name) => t.get("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = ?", [name])));
  return store;
}

async function openPostgres() {
  const { default: pg } = await import('pg');
  pg.types.setTypeParser(pg.types.builtins.INT8, Number);

  const url = new URL(config.databaseUrl);
  const isLocal = ['localhost', '127.0.0.1'].includes(url.hostname);
  if (!isLocal && !config.databaseCa) {
    throw new AppError(503, 'Máy chủ chưa khai báo DATABASE_CA_CERT: cần chứng chỉ CA để xác minh máy chủ cơ sở dữ liệu.');
  }
  url.searchParams.delete('sslmode'); // Cấu hình TLS được đặt rõ ràng bên dưới.
  const pool = new pg.Pool({
    connectionString: url.toString(),
    ssl: isLocal ? false : { ca: config.databaseCa, rejectUnauthorized: true },
    options: '-c search_path=portal', // Schema riêng, không đụng bảng của ứng dụng khác.
    max: 3,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 10_000,
  });
  pool.on('error', () => console.error('Mất kết nối cơ sở dữ liệu.'));

  const wrap = (client) => {
    const query = (sql, params = []) => {
      let i = 0;
      return client.query(sql.replace(/\?/g, () => `$${++i}`), params);
    };
    return {
      all: async (s, p) => (await query(s, p)).rows,
      get: async (s, p) => (await query(s, p)).rows[0],
      run: async (s, p) => (await query(s, p)).rowCount,
    };
  };
  const tx = async (fn) => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(wrap(client));
      await client.query('COMMIT');
      return result;
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  };
  await tx(async (t) => {
    await t.run('SELECT pg_advisory_xact_lock(727001)');
    await t.run('CREATE SCHEMA IF NOT EXISTS portal');
    await migrate(t, (name) => t.get("SELECT 1 AS found FROM information_schema.tables WHERE table_schema = 'portal' AND table_name = ?", [name]));
  });
  return { kind: 'postgres', ...wrap(pool), tx, close: () => pool.end() };
}

let opening;
export function getDb() {
  opening ??= (async () => {
    if (config.databaseUrl) return openPostgres();
    if (config.online) throw new AppError(503, 'Máy chủ chưa khai báo DATABASE_URL. Xem hướng dẫn triển khai trong README.');
    return openSqlite();
  })().catch((err) => {
    opening = undefined; // Cho phép thử lại ở yêu cầu sau.
    throw err;
  });
  return opening;
}
