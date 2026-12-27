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

function readToken(req) {
  for (const part of (req.headers.cookie || '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === COOKIE) return value;
  }
  return null;
}

async function idleWindow() {
  return (await readSettings()).autoLockMinutes * 60_000 + GRACE;
}

export async function startSession(res, scope = 'full') {
  const db = await getDb();
  const token = randomToken();
  const now = Date.now();
  await db.run('DELETE FROM sessions WHERE expires_at < ?', [now]);
  await db.run('INSERT INTO sessions (token_hash, scope, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [sha256(token), scope, now, now + await idleWindow()]);
  res.cookie(COOKIE, token, cookieOptions);
}

export async function endSession(req, res) {
  const token = readToken(req);
  if (token) await (await getDb()).run('DELETE FROM sessions WHERE token_hash = ?', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions);
}

export const requireSession = (scope = 'full') => async (req, res, next) => {
  const token = readToken(req);
  const db = await getDb();
  const hash = token && sha256(token);
  const session = hash && await db.get('SELECT * FROM sessions WHERE token_hash = ?', [hash]);
  const now = Date.now();
  const valid = session && session.scope === scope
    && session.expires_at > now && session.created_at + MAX_AGE > now;
  if (!valid) throw new AppError(401, 'Phiên làm việc đã khóa. Vui lòng nhập lại mật khẩu chủ.');
  await db.run('UPDATE sessions SET expires_at = ? WHERE token_hash = ?', [now + await idleWindow(), hash]);
  next();
};
