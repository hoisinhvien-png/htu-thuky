// Chống dò mật khẩu: từ lần sai thứ 5, khóa tạm 1 phút, rồi 5 phút, 15 phút, 1 giờ.
// Lượt thử được trừ TRƯỚC khi kiểm tra mật khẩu, trong một câu lệnh duy nhất, nên gửi
// nhiều yêu cầu song song cũng không vượt được giới hạn.
import net from 'node:net';
import { getDb } from '../database/db.js';
import { AppError } from './errors.js';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

function clientKey(ip) {
  const address = (ip || '').replace(/^::ffff:/, '');
  if (!net.isIPv6(address)) return address;
  // Một người dùng IPv6 thường có cả dải /64, nên gộp theo dải.
  const head = address.split('::')[0].split(':').filter(Boolean);
  return address.includes('::') && head.length < 4 ? `${head.join(':')}::` : head.slice(0, 4).join(':');
}

export async function reserveAttempt(kind, req) {
  const db = await getDb();
  const key = `${kind}:${clientKey(req.ip)}`;
  const now = Date.now();
  const row = await db.get(
    `INSERT INTO login_attempts (attempt_key, fails, last_at, locked_until) VALUES (?, 1, ?, 0)
     ON CONFLICT (attempt_key) DO UPDATE SET
       fails = CASE WHEN login_attempts.last_at < ? THEN 1 ELSE login_attempts.fails + 1 END,
       last_at = excluded.last_at,
       locked_until = CASE
         WHEN login_attempts.last_at < ? OR login_attempts.fails < 4 THEN 0
         WHEN login_attempts.fails = 4 THEN excluded.last_at + ${MINUTE}
         WHEN login_attempts.fails = 5 THEN excluded.last_at + ${5 * MINUTE}
         WHEN login_attempts.fails = 6 THEN excluded.last_at + ${15 * MINUTE}
         ELSE excluded.last_at + ${60 * MINUTE} END
     WHERE login_attempts.locked_until <= excluded.last_at
     RETURNING fails`,
    [key, now, now - DAY, now - DAY],
  );
  if (!row) {
    const locked = await db.get('SELECT locked_until FROM login_attempts WHERE attempt_key = ?', [key]);
    const seconds = Math.max(1, Math.ceil(((locked?.locked_until ?? now) - now) / 1000));
    throw new AppError(429, 'Nhập sai quá nhiều lần. Vui lòng chờ rồi thử lại.', { retryAfter: seconds });
  }
  return {
    remaining: Math.max(0, 5 - row.fails),
    succeed: () => db.run('DELETE FROM login_attempts WHERE attempt_key = ?', [key]),
  };
}
