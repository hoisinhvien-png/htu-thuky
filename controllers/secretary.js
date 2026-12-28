import { AppError } from '../services/errors.js';
import { safeEqual } from '../services/encryption.js';
import { isDay, today } from '../services/secretary-dates.js';
import * as mail from '../services/secretary-mail.js';
import { parseTasks } from '../services/secretary-parse.js';
import { buildReport } from '../services/secretary-report.js';
import * as tasks from '../services/secretary-tasks.js';

export async function list(req, res) {
  const since = req.query.all === '1' ? null : tasks.recentSince();
  res.json({ today: today(), since, tasks: await tasks.listTasks(req.user.id, { since }), people: await tasks.listPeople(req.user.id) });
}

// Chỉ tách câu và trả về để người dùng xem lại, chưa lưu gì.
export async function parse(req, res) {
  const text = typeof req.body?.text === 'string' ? req.body.text : '';
  if (!text.trim()) throw new AppError(400, 'Hãy viết vài câu về việc đã làm hoặc sẽ làm.');
  if (text.length > 5000) throw new AppError(400, 'Đoạn này dài quá 5.000 ký tự. Hãy chia thành nhiều lần.');
  const people = await tasks.listPeople(req.user.id);
  const accounts = new Map(people.map((p) => [p.name.toLowerCase(), p.account]));
  const items = parseTasks(text, { people: people.map((p) => p.name), spoken: req.body.spoken === true });
  res.json({ items: items.map((it) => ({ ...it, assigneeAccount: accounts.get(it.assigneeName.toLowerCase()) ?? '' })) });
}

export async function create(req, res) {
  res.status(201).json({ added: await tasks.createTasks(req.user.id, req.body?.items) });
}
export async function update(req, res) {
  await tasks.updateTask(req.params.id, req.user.id, req.body);
  res.json({ ok: true });
}
export async function status(req, res) {
  await tasks.setStatus(req.params.id, req.user.id, req.body?.status);
  res.json({ ok: true });
}
export async function respond(req, res) {
  await tasks.respond(req.params.id, req.user.id, req.body);
  res.json({ ok: true });
}
export async function remove(req, res) {
  await tasks.deleteTask(req.params.id, req.user.id);
  res.json({ ok: true });
}
export async function badge(req, res) {
  res.json({ count: await tasks.attention(req.user.id) });
}

export async function report(req, res) {
  const { from, to } = req.query;
  if (!isDay(from) || !isDay(to) || from > to) throw new AppError(400, 'Khoảng ngày báo cáo không hợp lệ.');
  const file = await buildReport(await tasks.listTasks(req.user.id), { from, to, person: req.user.displayName || req.user.username });
  res.set({
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="bao-cao-cong-viec-${from}-${to}.xlsx"`,
  }).send(file);
}

export async function mailStatus(req, res) {
  res.json(await mail.mailStatus(req.user.id));
}
export async function mailStart(req, res) {
  await mail.startMail(req.user.id, req.body?.email);
  res.json({ ok: true });
}
export async function mailConfirm(req, res) {
  await mail.confirmMail(req.user.id, req.body?.code);
  res.json({ ok: true });
}
export async function mailStop(req, res) {
  await mail.stopMail(req.user.id);
  res.json({ ok: true });
}

// Vercel gọi mỗi sáng, kèm CRON_SECRET. Không có phiên đăng nhập ở đây.
export async function cron(req, res) {
  const secret = process.env.CRON_SECRET || '';
  if (secret.length < 16 || !safeEqual(req.headers.authorization ?? '', `Bearer ${secret}`)) throw new AppError(401, 'Không được phép.');
  const host = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  res.json(await mail.sendDailyMail(host ? `https://${host}/` : 'http://localhost:3000/'));
}
