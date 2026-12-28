// Các thiết lập không nhạy cảm, lưu dưới dạng JSON trong bảng settings.
import { getDb } from '../database/db.js';
import { AppError } from './errors.js';

const RULES = {
  theme: { fallback: 'light', valid: (v) => ['light', 'dark', 'auto'].includes(v) },
  iconSize: { fallback: 'medium', valid: (v) => ['small', 'medium', 'large'].includes(v) },
  view: { fallback: 'grid', valid: (v) => ['grid', 'list'].includes(v) },
  autoLockMinutes: { fallback: 5, valid: (v) => Number.isInteger(v) && v >= 1 && v <= 30 },
  clipboardSeconds: { fallback: 30, valid: (v) => Number.isInteger(v) && v >= 10 && v <= 120 },
  askPassword: { fallback: false, valid: (v) => typeof v === 'boolean' },
};

export async function readSettings(userId, db) {
  const rows = await (db ?? await getDb()).all('SELECT name, value FROM settings WHERE user_id = ?', [userId]);
  const saved = Object.fromEntries(rows.map((r) => [r.name, JSON.parse(r.value)]));
  return Object.fromEntries(Object.entries(RULES).map(([name, rule]) => [name, saved[name] ?? rule.fallback]));
}

export async function writeSettings(userId, values, db) {
  const target = db ?? await getDb();
  for (const [name, value] of Object.entries(values ?? {})) {
    if (!Object.hasOwn(RULES, name) || !RULES[name].valid(value)) {
      throw new AppError(400, 'Thiết lập không hợp lệ.');
    }
  }
  for (const [name, value] of Object.entries(values ?? {})) {
    await target.run(
      'INSERT INTO settings (user_id, name, value) VALUES (?, ?, ?) ON CONFLICT (user_id, name) DO UPDATE SET value = excluded.value',
      [userId, name, JSON.stringify(value)],
    );
  }
}
