// Lưu logo: thư mục uploads/icons trên máy cá nhân, hoặc bảng icons khi dùng PostgreSQL
// (ổ đĩa của Vercel không giữ lại tệp sau mỗi lần chạy).
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '../database/db.js';
import { config } from './config.js';
import { AppError } from './errors.js';

const MAX_BYTES = 200 * 1024;
const MAX_ICONS = 1000;
const UUID = /^[0-9a-f-]{36}$/;
const folder = path.join(config.dataDir, 'uploads', 'icons');
const filePath = (id) => path.join(folder, `${id}.img`);

// Xác định loại ảnh bằng nội dung thật, không tin tên tệp. SVG bị từ chối vì có thể chứa mã lệnh.
function detectMime(buf) {
  if (buf.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png';
  if (buf.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'image/webp';
  throw new AppError(400, 'Chỉ nhận ảnh PNG, JPG hoặc WebP.');
}

export async function saveIcon(userId, base64, db) {
  if (typeof base64 !== 'string') throw new AppError(400, 'Thiếu dữ liệu ảnh.');
  const buf = Buffer.from(base64, 'base64');
  if (!buf.length || buf.length > MAX_BYTES) throw new AppError(400, 'Ảnh quá lớn.');
  const mime = detectMime(buf);
  const store = db ?? await getDb();
  const { total } = await store.get('SELECT COUNT(*) AS total FROM icons WHERE user_id = ?', [userId]);
  if (Number(total) >= MAX_ICONS) throw new AppError(400, 'Tài khoản đã lưu quá nhiều ảnh.');
  const id = crypto.randomUUID();
  const inDatabase = Boolean(config.databaseUrl);
  if (!inDatabase) {
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(filePath(id), buf);
  }
  await store.run('INSERT INTO icons (id, user_id, mime, data) VALUES (?, ?, ?, ?)',
    [id, userId, mime, inDatabase ? buf.toString('base64') : null]);
  return id;
}

export async function loadIcon(userId, id) {
  if (!UUID.test(id)) return null;
  const row = await (await getDb()).get('SELECT mime, data FROM icons WHERE id = ? AND user_id = ?', [id, userId]);
  if (!row) return null;
  const body = row.data ? Buffer.from(row.data, 'base64') : await fs.readFile(filePath(id)).catch(() => null);
  return body && { mime: row.mime, body };
}

export async function deleteIcon(userId, id, db) {
  if (!UUID.test(id)) return;
  const removed = await (db ?? await getDb()).run('DELETE FROM icons WHERE id = ? AND user_id = ?', [id, userId]);
  if (!Number(removed)) return;
  await fs.rm(filePath(id), { force: true }).catch(() => {});
}
