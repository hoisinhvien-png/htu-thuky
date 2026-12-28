// Tài khoản người dùng: kiểm tra thông tin, tìm kiếm và tạo mới.
import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import { AppError } from './errors.js';
import { seed } from './seed.js';

export function cleanUsername(value) {
  const name = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9._-]{2,29}$/.test(name)) {
    throw new AppError(400, 'Tên đăng nhập gồm 3 đến 30 ký tự: chữ không dấu, số, dấu chấm hoặc gạch.');
  }
  return name;
}

export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email) return null;
  if (email.length > 200 || !/^[^\s@<>"']+@[^\s@<>"']+\.[^\s@<>"']+$/.test(email)) throw new AppError(400, 'Địa chỉ email không hợp lệ.');
  return email;
}

export function cleanDisplayName(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '';
  if (!name || name.length > 80) throw new AppError(400, 'Vui lòng nhập họ tên, tối đa 80 ký tự.');
  return name;
}

// Tìm theo tên đăng nhập hoặc email. Email chưa được xác minh, nên không dùng làm bằng chứng danh tính.
export async function findUserRow(identifier) {
  const text = typeof identifier === 'string' ? identifier.trim().toLowerCase().slice(0, 200) : '';
  if (!text) return undefined;
  const column = text.includes('@') ? 'email' : 'username';
  return (await getDb()).get(`SELECT * FROM users WHERE ${column} = ?`, [text]);
}

export const publicUser = (row) => row && {
  id: row.id, username: row.username, email: row.email, displayName: row.display_name,
};

export const findAccount = async (identifier) => publicUser(await findUserRow(identifier)) ?? null;

export const getUserRow = async (id) => (await getDb()).get('SELECT * FROM users WHERE id = ?', [id]);

// secrets: các trường khóa đã được trình duyệt chuẩn bị, bỏ trống với tài khoản chỉ dùng Google.
export async function createAccount({ username, email, displayName, googleSub = null, secrets = {} }) {
  const id = crypto.randomUUID();
  const now = Date.now();
  await (await getDb()).tx(async (t) => {
    if (await t.get('SELECT id FROM users WHERE username = ?', [username])) throw new AppError(409, 'Tên đăng nhập này đã có người dùng.');
    if (email && await t.get('SELECT id FROM users WHERE email = ?', [email])) throw new AppError(409, 'Email này đã có tài khoản. Hãy đăng nhập.');
    const added = await t.run(
      `INSERT INTO users (id, username, email, display_name, google_sub, kdf, auth_hash, wrapped_key, recovery_hash, recovery_wrapped_key, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
      [id, username, email, displayName, googleSub, secrets.kdf ?? null, secrets.authHash ?? null, secrets.wrappedKey ?? null,
        secrets.recoveryHash ?? null, secrets.recoveryWrappedKey ?? null, now, now],
    );
    if (!Number(added)) throw new AppError(409, 'Tài khoản vừa được tạo ở nơi khác. Hãy thử đăng nhập.');
    await seed(t, id);
  });
  return id;
}

// Tên đăng nhập tự đặt cho người đăng ký bằng Google, lấy từ phần đầu của email.
export async function suggestUsername(email) {
  const base = email.split('@')[0].toLowerCase().replace(/[^a-z0-9._-]/g, '').replace(/^[._-]+/, '').slice(0, 22).padEnd(3, '0');
  const taken = await (await getDb()).get('SELECT id FROM users WHERE username = ?', [base]);
  return taken ? `${base}-${crypto.randomInt(100_000, 1_000_000)}` : base;
}
