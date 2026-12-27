import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import { AppError } from '../services/errors.js';
import { loadIcon, saveIcon } from '../services/icons.js';
import * as vault from '../services/password-manager.js';

export async function list(req, res) {
  res.json({ sites: await vault.listSites(), groups: await vault.listGroups() });
}

export async function create(req, res) {
  await vault.createSite(req.body);
  res.status(201).json({ ok: true });
}

export async function update(req, res) {
  await vault.updateSite(vault.checkId(req.params.id), req.body);
  res.json({ ok: true });
}

export async function remove(req, res) {
  await vault.deleteSite(req.params.id);
  res.json({ ok: true });
}

export async function order(req, res) {
  await vault.reorder('websites', req.body?.ids);
  res.json({ ok: true });
}

export async function credential(req, res) {
  const row = await (await getDb()).get('SELECT iv, ciphertext, tag FROM credentials WHERE website_id = ?',
    [vault.checkId(req.params.id)]);
  res.json({ credential: row ?? null });
}

export async function uploadIcon(req, res) {
  res.status(201).json({ id: await saveIcon(req.body?.data) });
}

export async function getIcon(req, res) {
  const icon = await loadIcon(req.params.id);
  if (!icon) throw new AppError(404, 'Không tìm thấy ảnh.');
  res.set('Cache-Control', 'private, no-store').type(icon.mime).send(icon.body);
}

// Nhập danh sách shortcut (không có tài khoản). Bỏ qua mục trùng cả tên lẫn địa chỉ.
export async function importList(req, res) {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length > 500) throw new AppError(400, 'Danh sách shortcut không hợp lệ.');
  const added = await (await getDb()).tx(async (t) => {
    const groups = new Map((await vault.listGroups(t)).map((g) => [g.name.toLowerCase(), g.id]));
    const existing = new Set((await vault.listSites(t)).map((s) => `${s.name}\n${s.url}`));
    let position = await vault.nextPosition(t);
    let count = 0;
    for (const item of items) {
      const icon = typeof item?.icon === 'string' && item.icon.startsWith('bi:') ? item.icon : '';
      const site = vault.cleanSite({ ...item, icon, id: crypto.randomUUID(), groupId: null });
      if (existing.has(`${site.name}\n${site.url}`)) continue;
      const groupName = vault.cleanText(item.group, 'tên nhóm', 50);
      if (groupName) {
        const key = groupName.toLowerCase();
        if (!groups.has(key)) {
          groups.set(key, crypto.randomUUID());
          await t.run('INSERT INTO site_groups (id, name, position) VALUES (?, ?, ?)',
            [groups.get(key), groupName, groups.size]);
        }
        site.groupId = groups.get(key);
      }
      await vault.insertSite(t, site, position++);
      existing.add(`${site.name}\n${site.url}`);
      count += 1;
    }
    return count;
  });
  res.json({ added, skipped: items.length - added });
}
