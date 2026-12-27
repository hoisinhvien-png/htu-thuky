// Sao lưu và khôi phục. Tệp sao lưu được trình duyệt mã hóa toàn bộ trước khi ghi ra đĩa.
import fs from 'node:fs/promises';
import path from 'node:path';
import { getDb } from '../database/db.js';
import { config } from './config.js';
import { checkEnvelope } from './encryption.js';
import { AppError } from './errors.js';
import { deleteIcon, loadIcon, saveIcon } from './icons.js';
import { checkId, cleanSite, cleanText, insertSite, listGroups, listSites, saveCredential } from './password-manager.js';
import { readSettings, writeSettings } from './settings-store.js';

const KEEP = 20;
const folder = path.join(config.dataDir, 'backups');

export async function collectData() {
  const db = await getDb();
  const user = await db.get('SELECT kdf, wrapped_key, recovery_wrapped_key FROM users WHERE id = 1');
  const credentials = await db.all('SELECT website_id, iv, ciphertext, tag FROM credentials');
  const byId = new Map(credentials.map(({ website_id: id, ...envelope }) => [id, envelope]));
  const sites = [];
  for (const { hasCredential, ...site } of await listSites()) {
    const icon = site.icon.startsWith('up:') ? await loadIcon(site.icon.slice(3)) : null;
    sites.push({ ...site, credential: byId.get(site.id) ?? null, iconData: icon?.body.toString('base64') ?? null });
  }
  return {
    keys: {
      kdf: JSON.parse(user.kdf),
      wrappedKey: JSON.parse(user.wrapped_key),
      recoveryWrappedKey: JSON.parse(user.recovery_wrapped_key),
    },
    data: { groups: await listGroups(), sites, settings: await readSettings() },
  };
}

// Bản cục bộ: giữ thêm một bản trong thư mục backups/, tối đa 20 bản gần nhất.
export async function storeLocalCopy(file) {
  if (config.online) return null;
  if (file?.format !== 'pdp-backup') throw new AppError(400, 'Tệp sao lưu không hợp lệ.');
  checkEnvelope(file.payload, 100 * 1024 * 1024);
  await fs.mkdir(folder, { recursive: true });
  const name = `sao-luu-${new Date().toISOString().replace(/[:.]/g, '-')}.json`;
  await fs.writeFile(path.join(folder, name), JSON.stringify(file));
  const all = (await fs.readdir(folder)).filter((f) => /^sao-luu-.*\.json$/.test(f)).sort();
  for (const old of all.slice(0, -KEEP)) await fs.rm(path.join(folder, old), { force: true });
  return name;
}

export async function restoreData({ groups, sites, settings } = {}) {
  if (!Array.isArray(groups) || !Array.isArray(sites) || groups.length > 200 || sites.length > 2000) {
    throw new AppError(400, 'Dữ liệu khôi phục không hợp lệ.');
  }
  const created = [];
  let oldIcons = [];
  try {
    await (await getDb()).tx(async (t) => {
      oldIcons = (await t.all('SELECT id FROM icons')).map((r) => r.id);
      await t.run('DELETE FROM websites');
      await t.run('DELETE FROM site_groups');
      for (const [position, group] of groups.entries()) {
        await t.run('INSERT INTO site_groups (id, name, position) VALUES (?, ?, ?)',
          [checkId(group?.id), cleanText(group.name, 'tên nhóm', 50, true), position]);
      }
      for (const [position, item] of sites.entries()) {
        const site = cleanSite(item);
        if (site.icon.startsWith('up:')) {
          const id = item.iconData ? await saveIcon(item.iconData, t) : null;
          if (id) created.push(id);
          site.icon = id ? `up:${id}` : '';
        }
        await insertSite(t, site, position);
        if (item.credential) await saveCredential(t, site.id, item.credential);
      }
      await writeSettings(settings, t);
    });
  } catch (err) {
    for (const id of created) await deleteIcon(id);
    throw err;
  }
  for (const id of oldIcons) await deleteIcon(id);
}
