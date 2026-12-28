// Chống dò mật khẩu: từ lần sai thứ 5 (hoặc giới hạn khác được truyền vào), khóa tạm 1 phút, rồi 5 phút, 15 phút, 1 giờ.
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

// subject: tài khoản đang thử. Bộ đếm tính theo cặp địa chỉ mạng và tài khoản, nên một người
// gõ sai không khóa cả cơ quan dùng chung mạng, và người lạ ở nơi khác không khóa được bạn.
export async function reserveAttempt(kind, req, { subject = '', limit = 5 } = {}) {
  const db = await getDb();
  const key = `${kind}:${clientKey(req.ip)}:${subject}`;
  const now = Date.now();
  const row = await db.get(
    `INSERT INTO login_attempts (attempt_key, fails, last_at, locked_until) VALUES (?, 1, ?, 0)
     ON CONFLICT (attempt_key) DO UPDATE SET
       fails = CASE WHEN login_attempts.last_at < ? THEN 1 ELSE login_attempts.fails + 1 END,
       last_at = excluded.last_at,
       locked_until = CASE
         WHEN login_attempts.last_at < ? OR login_attempts.fails < ${limit - 1} THEN 0
         WHEN login_attempts.fails = ${limit - 1} THEN excluded.last_at + ${MINUTE}
         WHEN login_attempts.fails = ${limit} THEN excluded.last_at + ${5 * MINUTE}
         WHEN login_attempts.fails = ${limit + 1} THEN excluded.last_at + ${15 * MINUTE}
         ELSE excluded.last_at + ${60 * MINUTE} END
     WHERE login_attempts.locked_until <= excluded.last_at
     RETURNING fails`,
    [key, now, now - DAY, now - DAY],
  );
  if (!row) {
    const locked = await db.get('SELECT locked_until FROM login_attempts WHERE attempt_key = ?', [key]);
    const seconds = Math.max(1, Math.ceil(((locked?.locked_until ?? now) - now) / 1000));
    throw new AppError(429, 'Thử quá nhiều lần. Vui lòng chờ rồi thử lại.', { retryAfter: seconds });
  }
  return {
    remaining: Math.max(0, limit - row.fails),
    succeed: () => db.run('DELETE FROM login_attempts WHERE attempt_key = ?', [key]),
    // Trả lại đúng một lượt, dùng cho bộ đếm chung của cả địa chỉ mạng.
    refund: () => db.run('UPDATE login_attempts SET fails = fails - 1, locked_until = 0 WHERE attempt_key = ? AND fails > 0', [key]),
  };
}
