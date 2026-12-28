import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import * as backup from '../services/backup.js';
import { AppError } from '../services/errors.js';
import { checkId, cleanText, listGroups, reorder } from '../services/password-manager.js';
import { readSettings, writeSettings } from '../services/settings-store.js';

export async function get(req, res) {
  res.json(await readSettings(req.user.id));
}

export async function put(req, res) {
  await (await getDb()).tx((t) => writeSettings(req.user.id, req.body, t));
  res.json(await readSettings(req.user.id));
}

export async function createGroup(req, res) {
  const name = cleanText(req.body?.name, 'tên nhóm', 50, true);
  const db = await getDb();
  const id = crypto.randomUUID();
  if ((await listGroups(req.user.id)).length >= 100) throw new AppError(400, 'Mỗi tài khoản có tối đa 100 nhóm.');
  const { next } = await db.get('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM site_groups WHERE user_id = ?', [req.user.id]);
  await db.run('INSERT INTO site_groups (id, user_id, name, position) VALUES (?, ?, ?, ?)', [id, req.user.id, name, Number(next)]);
  res.status(201).json({ id });
}

export async function renameGroup(req, res) {
  const name = cleanText(req.body?.name, 'tên nhóm', 50, true);
  const changed = await (await getDb()).run('UPDATE site_groups SET name = ? WHERE id = ? AND user_id = ?', [name, checkId(req.params.id), req.user.id]);
  if (!Number(changed)) throw new AppError(404, 'Không tìm thấy nhóm.');
  res.json({ ok: true });
}

export async function deleteGroup(req, res) {
  await (await getDb()).run('DELETE FROM site_groups WHERE id = ? AND user_id = ?', [checkId(req.params.id), req.user.id]);
  res.json({ ok: true });
}

export async function orderGroups(req, res) {
  await reorder(req.user.id, 'site_groups', req.body?.ids);
  res.json({ ok: true });
}

export async function backupData(req, res) {
  res.json(await backup.collectData(req.user.id));
}

export async function backupStore(req, res) {
  res.json({ savedAs: await backup.storeLocalCopy(req.user.id, req.body) });
}

export async function backupRestore(req, res) {
  await backup.restoreData(req.user.id, req.body);
  res.json({ ok: true });
}
