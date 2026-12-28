// Nhắc việc qua email. Chỉ gửi tới địa chỉ mà người dùng đã xác nhận bằng mã,
// nên không ai có thể khai email của người khác để hệ thống gửi thư làm phiền.
import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { getDb } from '../database/db.js';
import { safeEqual, sha256 } from './encryption.js';
import { AppError } from './errors.js';
import { cleanText } from './password-manager.js';
import { showDate, today } from './secretary-dates.js';
import { reminders } from './secretary-tasks.js';

const MINUTE = 60_000;
const settings = () => ({ user: process.env.SMTP_USER || '', pass: (process.env.SMTP_PASS || '').replace(/\s/g, '') });
export const mailReady = () => Boolean(settings().user && settings().pass);

let transport;
let sender = async (message) => {
  const { user, pass } = settings();
  transport ??= nodemailer.createTransport({ host: process.env.SMTP_HOST || 'smtp.gmail.com', port: 465, secure: true, auth: { user, pass } });
  await transport.sendMail({ from: { name: 'Thư ký công việc', address: user }, ...message });
};
export const useSender = (fn) => { sender = fn; }; // Dùng khi kiểm thử.

const readMail = async (userId) => (await getDb()).get('SELECT * FROM secretary_mail WHERE user_id = ?', [userId]);

export async function mailStatus(userId) {
  const row = await readMail(userId);
  return { available: mailReady(), email: row?.email ?? '', verified: Boolean(row && Number(row.verified)) };
}

export async function startMail(userId, value) {
  if (!mailReady()) throw new AppError(503, 'Máy chủ chưa được cài hộp thư gửi nhắc việc.');
  const email = cleanText(value, 'email', 200, true).toLowerCase();
  if (!/^[^\s@<>,;:"]+@[^\s@<>,;:"]+\.[^\s@<>,;:"]+$/.test(email)) throw new AppError(400, 'Địa chỉ email không hợp lệ.');
  const old = await readMail(userId);
  const now = Date.now();
  const sameDay = old && today(Number(old.code_sent_at)) === today(now);
  if (old && now - Number(old.code_sent_at) < MINUTE) throw new AppError(429, 'Vui lòng đợi một phút rồi gửi lại mã.');
  if (sameDay && Number(old.codes_today) >= 5) throw new AppError(429, 'Hôm nay đã gửi quá nhiều mã. Hãy thử lại vào ngày mai.');
  const code = String(crypto.randomInt(1_000_000)).padStart(6, '0');
  await (await getDb()).run(`INSERT INTO secretary_mail (user_id, email, verified, code_hash, code_tries, code_sent_at, codes_today, last_sent)
      VALUES (?, ?, 0, ?, 0, ?, ?, '') ON CONFLICT (user_id) DO UPDATE SET email = excluded.email, verified = 0, code_hash = excluded.code_hash,
      code_tries = 0, code_sent_at = excluded.code_sent_at, codes_today = excluded.codes_today`,
  [userId, email, sha256(`${userId}:${code}`), now, sameDay ? Number(old.codes_today) + 1 : 1]);
  try {
    await sender({ to: email, subject: 'Mã xác nhận email nhắc việc',
      text: `Mã xác nhận của bạn là ${code}. Mã có hiệu lực trong 15 phút.\n\nNếu bạn không yêu cầu, hãy bỏ qua thư này: sẽ không có thư nào khác được gửi tới bạn.` });
  } catch (err) {
    console.error(`Không gửi được thư: ${err.code || err.name}`);
    throw new AppError(502, 'Không gửi được thư. Hãy kiểm tra lại hộp thư gửi trên máy chủ.');
  }
}

export async function confirmMail(userId, value) {
  const db = await getDb();
  const row = await readMail(userId);
  if (!row || !row.code_hash || Date.now() - Number(row.code_sent_at) > 15 * MINUTE) throw new AppError(400, 'Mã đã hết hạn. Hãy gửi lại mã mới.');
  // Tăng số lần thử trước khi so sánh, để nhiều yêu cầu cùng lúc không vượt được giới hạn.
  const counted = await db.run("UPDATE secretary_mail SET code_tries = code_tries + 1 WHERE user_id = ? AND code_tries < 5 AND code_hash <> ''", [userId]);
  if (!Number(counted)) throw new AppError(429, 'Đã nhập sai quá nhiều lần. Hãy gửi lại mã mới.');
  const code = typeof value === 'string' ? value.trim() : '';
  if (!safeEqual(sha256(`${userId}:${code}`), row.code_hash)) throw new AppError(400, 'Mã không đúng.');
  await db.run("UPDATE secretary_mail SET verified = 1, code_hash = '' WHERE user_id = ?", [userId]);
}

export async function stopMail(userId) {
  // Giữ lại dòng dữ liệu để giới hạn số mã mỗi ngày vẫn có tác dụng.
  await (await getDb()).run("UPDATE secretary_mail SET email = '', verified = 0, code_hash = '' WHERE user_id = ?", [userId]);
}

const LABEL = { overdue: 'ĐÃ QUÁ HẠN', today: 'HẠN HÔM NAY', soon: 'SẮP ĐẾN HẠN' };

export function digest(tasks, link) {
  const parts = Object.entries(LABEL).map(([key, label]) => {
    const list = tasks.filter((t) => t.alert === key);
    if (!list.length) return '';
    return `${label}\n${list.map((t) => {
      const who = t.mine ? t.assigneeName && `giao cho ${t.assigneeName}` : `${t.ownerName} giao`;
      return `- ${t.title} (hạn ${showDate(t.dueDate)}${t.dueTime ? ` ${t.dueTime}` : ''}${who ? `, ${who}` : ''})`;
    }).join('\n')}`;
  }).filter(Boolean);
  return `${parts.join('\n\n')}\n\nMở thư ký: ${link}\nMuốn ngừng nhận thư này, vào Thư ký > Nhắc việc > Tắt email.`;
}

// Chạy mỗi sáng. Đánh dấu ngày trước khi gửi nên chạy lại trong ngày không gửi trùng.
export async function sendDailyMail(link) {
  if (!mailReady()) return { sent: 0, failed: 0, ready: false };
  const db = await getDb();
  const now = today();
  let sent = 0;
  let failed = 0;
  for (const row of await db.all('SELECT * FROM secretary_mail WHERE verified = 1 AND last_sent <> ?', [now])) {
    const tasks = await reminders(row.user_id);
    if (!tasks.length) continue;
    if (!Number(await db.run('UPDATE secretary_mail SET last_sent = ? WHERE user_id = ? AND last_sent <> ?', [now, row.user_id, now]))) continue;
    try {
      await sender({ to: row.email, subject: `Nhắc việc ${showDate(now)}: ${tasks.length} việc cần chú ý`, text: digest(tasks, link) });
      sent += 1;
    } catch (err) {
      failed += 1;
      await db.run('UPDATE secretary_mail SET last_sent = ? WHERE user_id = ?', [row.last_sent, row.user_id]);
      console.error(`Không gửi được thư nhắc việc: ${err.code || err.name}`);
    }
  }
  return { sent, failed, ready: true };
}
