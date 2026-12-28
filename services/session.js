// Phiên đăng nhập: cookie HttpOnly, trong cơ sở dữ liệu chỉ lưu giá trị băm của mã phiên.
import { getDb } from '../database/db.js';
import { config } from './config.js';
import { randomToken, sha256 } from './encryption.js';
import { AppError } from './errors.js';
import { readSettings } from './settings-store.js';

const COOKIE = config.online ? '__Host-portal' : 'portal_session';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: config.online, path: '/' };
const MAX_AGE = 12 * 60 * 60_000;
const GRACE = 60_000; // Trình duyệt tự khóa trước, máy chủ hết hạn sau đó một phút.

export function readCookie(req, wanted) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === wanted) return value;
  }
  return null;
}

const idleWindow = async (userId) => (await readSettings(userId)).autoLockMinutes * 60_000 + GRACE;

export async function startSession(res, userId, scope = 'full') {
  const db = await getDb();
  const token = randomToken();
  const now = Date.now();
  await db.run('DELETE FROM sessions WHERE expires_at < ?', [now]);
  await db.run('INSERT INTO sessions (token_hash, user_id, scope, created_at, expires_at) VALUES (?, ?, ?, ?, ?)',
    [sha256(token), userId, scope, now, now + await idleWindow(userId)]);
  res.cookie(COOKIE, token, cookieOptions);
}

export async function endSession(req, res) {
  const token = readCookie(req, COOKIE);
  if (token) await (await getDb()).run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

// Trả về người dùng của phiên hiện tại và gia hạn phiên, hoặc null nếu chưa đăng nhập.
export async function currentUser(req, scope = 'full') {
  const token = readCookie(req, COOKIE);
  if (!token) return null;
  const db = await getDb();
  const hash = sha256(token);
  const now = Date.now();
  const row = await db.get(
    `SELECT u.id, u.username, u.email, u.display_name FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.scope = ? AND s.expires_at > ? AND s.created_at > ?`,
    [hash, scope, now, now - MAX_AGE],
  );
  if (!row) return null;
  await db.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', [now + await idleWindow(row.id), hash]);
  return { id: row.id, username: row.username, email: row.email, displayName: row.display_name };
}

export const requireSession = (scope = 'full') => async (req, res, next) => {
  req.user = await currentUser(req, scope);
  if (!req.user) throw new AppError(401, 'Phiên làm việc đã khóa. Vui lòng đăng nhập lại.');
  next();
};
