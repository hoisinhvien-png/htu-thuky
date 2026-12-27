import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import * as backup from '../services/backup.js';
import { AppError } from '../services/errors.js';
import { checkId, cleanText, reorder } from '../services/password-manager.js';
import { readSettings, writeSettings } from '../services/settings-store.js';

export async function get(req, res) {
  res.json(await readSettings());
}

export async function put(req, res) {
  await (await getDb()).tx((t) => writeSettings(req.body, t));
  res.json(await readSettings());
}

export async function createGroup(req, res) {
  const name = cleanText(req.body?.name, 'tên nhóm', 50, true);
  const db = await getDb();
  const id = crypto.randomUUID();
  const { next } = await db.get('SELECT COALESCE(MAX(position), -1) + 1 AS next FROM site_groups');
  await db.run('INSERT INTO site_groups (id, name, position) VALUES (?, ?, ?)', [id, name, Number(next)]);
  res.status(201).json({ id });
}

export async function renameGroup(req, res) {
  const name = cleanText(req.body?.name, 'tên nhóm', 50, true);
  const changed = await (await getDb()).run('UPDATE site_groups SET name = ? WHERE id = ?', [name, checkId(req.params.id)]);
  if (!Number(changed)) throw new AppError(404, 'Không tìm thấy nhóm.');
  res.json({ ok: true });
}

export async function deleteGroup(req, res) {
  await (await getDb()).run('DELETE FROM site_groups WHERE id = ?', [checkId(req.params.id)]);
  res.json({ ok: true });
}

export async function orderGroups(req, res) {
  await reorder('site_groups', req.body?.ids);
  res.json({ ok: true });
}

export async function backupData(req, res) {
  res.json(await backup.collectData());
}

export async function backupStore(req, res) {
  res.json({ savedAs: await backup.storeLocalCopy(req.body) });
}

export async function backupRestore(req, res) {
  await backup.restoreData(req.body);
  res.json({ ok: true });
}
