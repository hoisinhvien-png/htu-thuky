import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import { AppError } from '../services/errors.js';
import { loadIcon, saveIcon } from '../services/icons.js';
import * as vault from '../services/password-manager.js';

export async function list(req, res) {
  res.json({ sites: await vault.listSites(req.user.id), groups: await vault.listGroups(req.user.id) });
}

export async function create(req, res) {
  await vault.createSite(req.user.id, req.body);
  res.status(201).json({ ok: true });
}

export async function update(req, res) {
  await vault.updateSite(req.user.id, vault.checkId(req.params.id), req.body);
  res.json({ ok: true });
}

export async function remove(req, res) {
  await vault.deleteSite(req.user.id, req.params.id);
  res.json({ ok: true });
}

export async function order(req, res) {
  await vault.reorder(req.user.id, 'websites', req.body?.ids);
  res.json({ ok: true });
}

export async function credential(req, res) {
  const row = await (await getDb()).get(`SELECT c.iv, c.ciphertext, c.tag FROM credentials c
     JOIN websites w ON w.id = c.website_id WHERE c.website_id = ? AND w.user_id = ?`,
    [vault.checkId(req.params.id), req.user.id]);
  res.json({ credential: row ?? null });
}

export async function uploadIcon(req, res) {
  res.status(201).json({ id: await saveIcon(req.user.id, req.body?.data) });
}

export async function getIcon(req, res) {
  const icon = await loadIcon(req.user.id, req.params.id);
  if (!icon) throw new AppError(404, 'Không tìm thấy ảnh.');
  res.set('Cache-Control', 'private, no-store').type(icon.mime).send(icon.body);
}

// Nhập danh sách shortcut (không có tài khoản). Bỏ qua mục trùng cả tên lẫn địa chỉ.
export async function importList(req, res) {
  const items = req.body?.items;
  if (!Array.isArray(items) || items.length > 500) throw new AppError(400, 'Danh sách shortcut không hợp lệ.');
  const added = await (await getDb()).tx(async (t) => {
    const groups = new Map((await vault.listGroups(req.user.id, t)).map((g) => [g.name.toLowerCase(), g.id]));
    const existing = new Set((await vault.listSites(req.user.id, t)).map((s) => `${s.name}\n${s.url}`));
    let position = await vault.nextPosition(t, req.user.id);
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
          await t.run('INSERT INTO site_groups (id, user_id, name, position) VALUES (?, ?, ?, ?)',
            [groups.get(key), req.user.id, groupName, groups.size]);
        }
        site.groupId = groups.get(key);
      }
      if (existing.size >= vault.MAX_SITES) throw new AppError(400, `Mỗi tài khoản lưu tối đa ${vault.MAX_SITES} website.`);
      await vault.insertSite(t, req.user.id, site, position++);
      existing.add(`${site.name}\n${site.url}`);
      count += 1;
    }
    return count;
  });
  res.json({ added, skipped: items.length - added });
}
