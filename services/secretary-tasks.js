// Công việc: kiểm tra dữ liệu, quyền xem và quyền sửa. Mọi truy vấn đều lọc theo tài khoản.
import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import { findAccount } from './accounts.js';
import { AppError } from './errors.js';
import { checkId, cleanText } from './password-manager.js';
import { addDays, daysBetween, isDay, isTime, today } from './secretary-dates.js';

export const STATUSES = ['todo', 'doing', 'done'];
const MAX_TASKS = 5000;

const pick = (value, allowed, fallback) => {
  if (value === undefined || value === null) return fallback;
  if (!allowed.includes(value)) throw new AppError(400, 'Thông tin công việc không hợp lệ.');
  return value;
};
const day = (value, label) => {
  if (value === undefined || value === null || value === '') return null;
  if (!isDay(value)) throw new AppError(400, `Phần ${label} không phải là ngày hợp lệ.`);
  return value;
};

function cleanTask(body) {
  const status = pick(body?.status, STATUSES, 'todo');
  const dueDate = day(body?.dueDate, 'hạn');
  const dueTime = body?.dueTime || null;
  if (dueTime && !isTime(dueTime)) throw new AppError(400, 'Giờ không hợp lệ.');
  const remindDays = body?.remindDays ?? 1;
  if (!Number.isInteger(remindDays) || remindDays < 0 || remindDays > 30) throw new AppError(400, 'Số ngày nhắc trước không hợp lệ.');
  return {
    title: cleanText(body?.title, 'tên việc', 300, true),
    note: cleanText(body?.note, 'ghi chú', 4000),
    source: cleanText(body?.source, 'câu gốc', 1000),
    status,
    priority: pick(body?.priority, ['normal', 'high'], 'normal'),
    dueDate,
    dueTime: dueDate ? dueTime : null,
    doneDate: status === 'done' ? day(body?.doneDate, 'ngày làm xong') ?? today() : null,
    remindDays,
    assigneeName: cleanText(body?.assigneeName, 'tên người được giao', 100),
    assigneeAccount: cleanText(body?.assigneeAccount, 'tài khoản người được giao', 100).replace(/^@/, '').toLowerCase(),
  };
}

// Chỉ tìm theo đúng tên đăng nhập: email trong hệ thống chưa được xác minh nên không dùng để nhận diện người.
async function resolveAccount(username, userId) {
  if (!username) return null;
  const account = username.includes('@') ? null : await findAccount(username);
  if (!account || account.username !== username) throw new AppError(400, `Không có tài khoản nào tên đăng nhập là “${username}”.`);
  if (account.id === userId) throw new AppError(400, 'Đây là tài khoản của chính bạn. Hãy để trống ô tài khoản nếu bạn tự làm.');
  return account;
}

const SELECT = `SELECT t.*, o.display_name AS owner_name, o.username AS owner_username, a.username AS assignee_username, a.display_name AS assignee_display
  FROM secretary_tasks t JOIN users o ON o.id = t.user_id LEFT JOIN users a ON a.id = t.assignee_id`;

// Mức nhắc: quá hạn, hôm nay, sắp đến hạn (trong số ngày nhắc trước của từng việc).
export function alertOf(task, now = today()) {
  if (task.status === 'done' || !task.dueDate) return '';
  const left = daysBetween(now, task.dueDate);
  if (left < 0) return 'overdue';
  if (left === 0) return 'today';
  return left <= task.remindDays ? 'soon' : '';
}

function view(row, userId) {
  const mine = row.user_id === userId;
  const task = {
    id: row.id, mine, title: row.title, note: row.note, source: mine ? row.source : '',
    status: row.status, priority: row.priority, dueDate: row.due_date, dueTime: row.due_time, doneDate: row.done_date,
    remindDays: Number(row.remind_days), assigneeName: row.assignee_name || row.assignee_display || '',
    assigneeAccount: row.assignee_username ?? '', assignState: row.assign_state, reply: row.reply,
    ownerName: row.owner_name || row.owner_username, createdAt: Number(row.created_at), updatedAt: Number(row.updated_at),
  };
  task.alert = alertOf(task);
  return task;
}

// Việc của mình, cộng với việc người khác giao cho mình (trừ việc đã từ chối).
export async function listTasks(userId, { since = null } = {}) {
  const rows = await (await getDb()).all(
    `${SELECT} WHERE (t.user_id = ? OR (t.assignee_id = ? AND t.assign_state <> 'declined'))
     AND (t.status <> 'done' OR t.done_date >= ?) ORDER BY t.created_at, t.id`,
    [userId, userId, since ?? '0000-00-00'],
  );
  return rows.map((row) => view(row, userId));
}

// Những người từng được giao việc, để gợi ý và để nhận ra tên trong câu.
export async function listPeople(userId) {
  const rows = await (await getDb()).all(
    `SELECT t.assignee_name AS name, a.username AS account, MAX(t.created_at) AS used
     FROM secretary_tasks t LEFT JOIN users a ON a.id = t.assignee_id
     WHERE t.user_id = ? AND t.assignee_name <> '' GROUP BY t.assignee_name, a.username ORDER BY used DESC LIMIT 200`, [userId]);
  const people = new Map();
  for (const row of rows) {
    const key = row.name.toLowerCase();
    if (!people.has(key)) people.set(key, { name: row.name, account: row.account ?? '' });
    else if (!people.get(key).account && row.account) people.get(key).account = row.account;
  }
  return [...people.values()];
}

export async function createTasks(userId, items) {
  if (!Array.isArray(items) || !items.length || items.length > 100) throw new AppError(400, 'Danh sách công việc không hợp lệ.');
  const tasks = [];
  for (const item of items) {
    const task = cleanTask(item);
    tasks.push([task, await resolveAccount(task.assigneeAccount, userId)]);
  }
  const db = await getDb();
  await db.tx(async (t) => {
    const { count } = await t.get('SELECT COUNT(*) AS count FROM secretary_tasks WHERE user_id = ?', [userId]);
    if (Number(count) + tasks.length > MAX_TASKS) throw new AppError(400, `Mỗi tài khoản lưu tối đa ${MAX_TASKS} việc. Hãy xóa bớt việc cũ.`);
    let now = Date.now();
    for (const [task, account] of tasks) {
      await t.run(`INSERT INTO secretary_tasks (id, user_id, title, note, source, status, priority, due_date, due_time, done_date,
          remind_days, assignee_name, assignee_id, assign_state, reply, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', ?, ?)`,
      [crypto.randomUUID(), userId, task.title, task.note, task.source, task.status, task.priority, task.dueDate, task.dueTime, task.doneDate,
        task.remindDays, task.assigneeName || account?.displayName || account?.username || '', account?.id ?? null, account ? 'pending' : '', now, now]);
      now += 1; // Giữ đúng thứ tự trong câu.
    }
  });
  return tasks.length;
}

async function findTask(id, userId) {
  const row = await (await getDb()).get(`${SELECT} WHERE t.id = ? AND (t.user_id = ? OR (t.assignee_id = ? AND t.assign_state <> 'declined'))`,
    [checkId(id), userId, userId]);
  if (!row) throw new AppError(404, 'Không tìm thấy công việc.');
  return row;
}

async function ownTask(id, userId) {
  const row = await findTask(id, userId);
  if (row.user_id !== userId) throw new AppError(403, 'Chỉ người giao việc mới sửa hoặc xóa được việc này.');
  return row;
}

export async function updateTask(id, userId, body) {
  const old = await ownTask(id, userId);
  const task = cleanTask({ source: old.source, ...body });
  // Giữ nguyên người được giao thì không cần tra lại, và không mất trạng thái đã nhận.
  const same = task.assigneeAccount && task.assigneeAccount === old.assignee_username;
  const account = same ? { id: old.assignee_id, username: old.assignee_username } : await resolveAccount(task.assigneeAccount, userId);
  const state = same ? old.assign_state : account ? 'pending' : '';
  await (await getDb()).run(`UPDATE secretary_tasks SET title = ?, note = ?, status = ?, priority = ?, due_date = ?, due_time = ?, done_date = ?,
      remind_days = ?, assignee_name = ?, assignee_id = ?, assign_state = ?, reply = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
  [task.title, task.note, task.status, task.priority, task.dueDate, task.dueTime, task.doneDate, task.remindDays,
    task.assigneeName || account?.displayName || account?.username || '', account?.id ?? null, state, same ? old.reply : '', Date.now(), id, userId]);
}

export async function setStatus(id, userId, status) {
  const row = await findTask(id, userId);
  if (!STATUSES.includes(status)) throw new AppError(400, 'Trạng thái không hợp lệ.');
  // Người được giao cập nhật tiến độ thì coi như đã nhận việc.
  const state = row.user_id !== userId && row.assign_state === 'pending' ? 'accepted' : row.assign_state;
  await (await getDb()).run('UPDATE secretary_tasks SET status = ?, done_date = ?, assign_state = ?, updated_at = ? WHERE id = ?',
    [status, status === 'done' ? today() : null, state, Date.now(), id]);
}

export async function respond(id, userId, body) {
  const row = await findTask(id, userId);
  if (row.assignee_id !== userId) throw new AppError(403, 'Việc này không giao cho bạn.');
  const state = pick(body?.state, ['accepted', 'declined'], row.assign_state);
  const reply = body?.reply === undefined ? row.reply : cleanText(body.reply, 'phản hồi', 1000);
  await (await getDb()).run('UPDATE secretary_tasks SET assign_state = ?, reply = ?, updated_at = ? WHERE id = ? AND assignee_id = ?',
    [state, reply, Date.now(), id, userId]);
}

export async function deleteTask(id, userId) {
  await ownTask(id, userId);
  await (await getDb()).run('DELETE FROM secretary_tasks WHERE id = ? AND user_id = ?', [id, userId]);
}

// Việc cần nhắc một người: việc của mình và việc được giao. Việc mình đã giao cho tài khoản khác vẫn nhắc để theo dõi.
export async function reminders(userId) {
  const open = await listTasks(userId, { since: '9999-12-31' });
  const order = { overdue: 0, today: 1, soon: 2 };
  return open.filter((t) => t.alert).sort((a, b) => order[a.alert] - order[b.alert]
    || `${a.dueDate}${a.dueTime ?? '99'}`.localeCompare(`${b.dueDate}${b.dueTime ?? '99'}`));
}

// Con số trên nút "Thư ký": việc cần nhắc và việc mới được giao mà chưa nhận.
export async function attention(userId) {
  const open = await listTasks(userId, { since: '9999-12-31' });
  return open.filter((t) => t.alert || (!t.mine && t.assignState === 'pending')).length;
}

export const recentSince = () => addDays(today(), -60);
