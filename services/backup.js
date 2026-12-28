// Sao lưu và khôi phục. Tệp sao lưu được trình duyệt mã hóa toàn bộ trước khi ghi ra đĩa.
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '../database/db.js';
import { config } from './config.js';
import { checkEnvelope } from './encryption.js';
import { AppError } from './errors.js';
import { deleteIcon, loadIcon, saveIcon } from './icons.js';
import { checkId, cleanSite, cleanText, insertSite, listGroups, listSites, MAX_SITES, saveCredential } from './password-manager.js';
import { readSettings, writeSettings } from './settings-store.js';

const KEEP = 20;
const folder = path.join(config.dataDir, 'backups');

export async function collectData(userId) {
  const db = await getDb();
  const user = await db.get('SELECT kdf, wrapped_key, recovery_wrapped_key FROM users WHERE id = ?', [userId]);
  if (!user.wrapped_key) throw new AppError(409, 'Cần tạo mật khẩu kho trước khi sao lưu.');
  const credentials = await db.all(
    `SELECT c.website_id, c.iv, c.ciphertext, c.tag FROM credentials c
     JOIN websites w ON w.id = c.website_id WHERE w.user_id = ?`, [userId]);
  const byId = new Map(credentials.map(({ website_id: id, ...envelope }) => [id, envelope]));
  const sites = [];
  for (const { hasCredential, ...site } of await listSites(userId)) {
    const icon = site.icon.startsWith('up:') ? await loadIcon(userId, site.icon.slice(3)) : null;
    sites.push({ ...site, credential: byId.get(site.id) ?? null, iconData: icon?.body.toString('base64') ?? null });
  }
  return {
    keys: {
      kdf: JSON.parse(user.kdf),
      wrappedKey: JSON.parse(user.wrapped_key),
      recoveryWrappedKey: JSON.parse(user.recovery_wrapped_key),
    },
    data: { groups: await listGroups(userId), sites, settings: await readSettings(userId) },
  };
}

// Bản cục bộ: giữ thêm một bản trong thư mục backups/, tối đa 20 bản gần nhất cho mỗi tài khoản.
export async function storeLocalCopy(userId, file) {
  if (config.online) return null;
  if (file?.format !== 'pdp-backup') throw new AppError(400, 'Tệp sao lưu không hợp lệ.');
  checkEnvelope(file.payload, 100 * 1024 * 1024);
  await fs.mkdir(folder, { recursive: true });
  const prefix = `sao-luu-${userId.slice(0, 8)}-`;
  const name = `${prefix}${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await fs.writeFile(path.join(folder, name), JSON.stringify(file));
  const all = (await fs.readdir(folder)).filter((f) => f.startsWith(prefix)).sort();
  for (const old of all.slice(0, -KEEP)) await fs.rm(path.join(folder, old), { force: true });
  return name;
}

export async function restoreData(userId, { groups, sites, settings } = {}) {
  if (!Array.isArray(groups) || !Array.isArray(sites) || groups.length > 200 || sites.length > MAX_SITES) {
    throw new AppError(400, 'Dữ liệu khôi phục không hợp lệ.');
  }
  const created = [];
  let oldIcons = [];
  try {
    await (await getDb()).tx(async (t) => {
      oldIcons = (await t.all('SELECT id FROM icons WHERE user_id = ?', [userId])).map((r) => r.id);
      await t.run('DELETE FROM websites WHERE user_id = ?', [userId]);
      await t.run('DELETE FROM site_groups WHERE user_id = ?', [userId]);
      for (const [position, group] of groups.entries()) {
        await t.run('INSERT INTO site_groups (id, user_id, name, position) VALUES (?, ?, ?, ?)',
          [checkId(group?.id), userId, cleanText(group.name, 'tên nhóm', 50, true), position]);
      }
      for (const [position, item] of sites.entries()) {
        const site = cleanSite(item);
        if (site.groupId && !groups.some((g) => g.id === site.groupId)) throw new AppError(400, 'Dữ liệu khôi phục không hợp lệ.');
        if (site.icon.startsWith('up:')) {
          const id = item.iconData ? await saveIcon(userId, item.iconData, t) : null;
          if (id) created.push(id);
          site.icon = id ? `up:${id}` : '';
        }
        await insertSite(t, userId, site, position);
        if (item.credential) await saveCredential(t, site.id, item.credential);
      }
      await writeSettings(userId, settings, t);
    });
  } catch (err) {
    for (const id of created) await deleteIcon(userId, id);
    throw err;
  }
  for (const id of oldIcons) await deleteIcon(userId, id);
}
