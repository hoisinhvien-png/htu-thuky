// Quản lý shortcut, nhóm và kho tài khoản (chỉ lưu bản mã).
import { getDb } from '../database/db.js';
import { checkEnvelope } from './encryption.js';
import { AppError } from './errors.js';
import { deleteIcon } from './icons.js';

export const MAX_SITES = 500;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export function checkId(id) {
  if (typeof id !== 'string' || !UUID.test(id)) throw new AppError(400, 'Mã định danh không hợp lệ.');
  return id;
}

export function cleanText(value, label, max, required = false) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (required && !text) throw new AppError(400, `Vui lòng nhập ${label}.`);
  if (text.length > max) throw new AppError(400, `Phần ${label} dài quá ${max} ký tự.`);
  return text;
}

// Chỉ nhận http/https để chặn địa chỉ dạng javascript:, data:, file:...
export function cleanUrl(value) {
  const text = cleanText(value, 'địa chỉ website', 2000);
  if (!text) return '';
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new AppError(400, 'Địa chỉ website không hợp lệ.');
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) {
    throw new AppError(400, 'Địa chỉ website phải bắt đầu bằng http:// hoặc https:// và không chứa mật khẩu.');
  }
  return url.href;
}

export function cleanSite(input) {
  const icon = typeof input?.icon === 'string' ? input.icon : '';
  if (icon && !/^bi:[a-z0-9-]{1,40}$/.test(icon) && !/^up:[0-9a-f-]{36}$/.test(icon)) {
    throw new AppError(400, 'Biểu tượng không hợp lệ.');
  }
  return {
    id: checkId(input?.id),
    name: cleanText(input.name, 'tên nền tảng', 100, true),
    url: cleanUrl(input.url),
    description: cleanText(input.description, 'mô tả', 300),
    groupId: input.groupId ? checkId(input.groupId) : null,
    icon,
    color: /^#[0-9a-f]{6}$/i.test(input.color ?? '') ? input.color : '#0f5c6e',
  };
}

export async function insertSite(db, userId, site, position) {
  const now = Date.now();
  await db.run(
    `INSERT INTO websites (id, user_id, name, url, description, group_id, icon, color, position, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [site.id, userId, site.name, site.url, site.description, site.groupId, site.icon, site.color, position, now, now],
  );
}

export async function saveCredential(db, websiteId, envelope) {
  const { iv, ciphertext, tag } = checkEnvelope(envelope);
  await db.run(
    `INSERT INTO credentials (website_id, iv, ciphertext, tag, updated_at) VALUES (?, ?, ?, ?, ?)
     ON CONFLICT (website_id) DO UPDATE SET iv = excluded.iv, ciphertext = excluded.ciphertext,
       tag = excluded.tag, updated_at = excluded.updated_at`,
    [websiteId, iv, ciphertext, tag, Date.now()],
  );
}

export const nextPosition = async (db, userId) =>
  Number((await db.get('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM websites WHERE user_id = ?', [userId])).next);

export async function listSites(userId, db) {
  const rows = await (db ?? await getDb()).all(
    `SELECT w.*, CASE WHEN c.website_id IS NULL THEN 0 ELSE 1 END AS has_credential
     FROM websites w LEFT JOIN credentials c ON c.website_id = w.id
     WHERE w.user_id = ? ORDER BY w.position, w.created_at`, [userId],
  );
  return rows.map((r) => ({
    id: r.id, name: r.name, url: r.url, description: r.description, groupId: r.group_id,
    icon: r.icon, color: r.color, hasCredential: Boolean(r.has_credential),
  }));
}

export async function listGroups(userId, db) {
  return (await (db ?? await getDb()).all('SELECT id, name FROM site_groups WHERE user_id = ? ORDER BY position', [userId])).map((r) => ({ ...r }));
}

async function checkReferences(db, userId, site) {
  if (site.groupId && !await db.get('SELECT id FROM site_groups WHERE id = ? AND user_id = ?', [site.groupId, userId])) {
    throw new AppError(400, 'Nhóm đã chọn không còn tồn tại.');
  }
  if (site.icon.startsWith('up:') && !await db.get('SELECT id FROM icons WHERE id = ? AND user_id = ?', [site.icon.slice(3), userId])) {
    throw new AppError(400, 'Không tìm thấy ảnh đã tải lên.');
  }
}

// credential: bản mã để lưu, null để xóa, bỏ trống (undefined) để giữ nguyên.
async function applyCredential(db, id, credential) {
  if (credential === null) await db.run('DELETE FROM credentials WHERE website_id = ?', [id]);
  else if (credential !== undefined) await saveCredential(db, id, credential);
}

export async function createSite(userId, input) {
  const site = cleanSite(input);
  await (await getDb()).tx(async (t) => {
    if (await t.get('SELECT id FROM websites WHERE id = ?', [site.id])) throw new AppError(409, 'Website đã tồn tại.');
    await checkReferences(t, userId, site);
    const position = await nextPosition(t, userId);
    if ((await listSites(userId, t)).length >= MAX_SITES) throw new AppError(400, `Mỗi tài khoản lưu tối đa ${MAX_SITES} website.`);
    await insertSite(t, userId, site, position);
    await applyCredential(t, site.id, input.credential);
  });
}

export async function updateSite(userId, id, input) {
  const site = cleanSite({ ...input, id });
  const oldIcon = await (await getDb()).tx(async (t) => {
    const old = await t.get('SELECT icon FROM websites WHERE id = ? AND user_id = ?', [id, userId]);
    if (!old) throw new AppError(404, 'Không tìm thấy website.');
    await checkReferences(t, userId, site);
    await t.run(
      `UPDATE websites SET name = ?, url = ?, description = ?, group_id = ?, icon = ?, color = ?, updated_at = ? WHERE id = ? AND user_id = ?`,
      [site.name, site.url, site.description, site.groupId, site.icon, site.color, Date.now(), id, userId],
    );
    await applyCredential(t, id, input.credential);
    return old.icon;
  });
  if (oldIcon.startsWith('up:') && oldIcon !== site.icon) await deleteIcon(userId, oldIcon.slice(3));
}

export async function deleteSite(userId, id) {
  const db = await getDb();
  const row = await db.get('SELECT icon FROM websites WHERE id = ? AND user_id = ?', [checkId(id), userId]);
  if (!row) throw new AppError(404, 'Không tìm thấy website.');
  await db.run('DELETE FROM websites WHERE id = ? AND user_id = ?', [id, userId]); // credentials bị xóa theo (ON DELETE CASCADE)
  if (row.icon.startsWith('up:')) await deleteIcon(userId, row.icon.slice(3));
}

export async function reorder(userId, table, ids) {
  if (!['websites', 'site_groups'].includes(table)) throw new Error('Bảng không hợp lệ');
  if (!Array.isArray(ids) || ids.length > 2000) throw new AppError(400, 'Thứ tự không hợp lệ.');
  ids.forEach(checkId);
  await (await getDb()).tx(async (t) => {
    for (const [position, id] of ids.entries()) {
      await t.run(`UPDATE ${table} SET position = ? WHERE id = ? AND user_id = ?`, [position, id, userId]);
    }
  });
}
