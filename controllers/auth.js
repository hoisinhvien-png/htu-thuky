import { getDb } from '../database/db.js';
import { config } from '../services/config.js';
import { checkEnvelope, checkKdf, checkKey, hashAuthKey, safeEqual, verifyAuthKey } from '../services/encryption.js';
import { AppError } from '../services/errors.js';
import { reserveAttempt } from '../services/rate-limit.js';
import { seed } from '../services/seed.js';
import { endSession, startSession } from '../services/session.js';

const getUser = async () => (await getDb()).get('SELECT * FROM users WHERE id = 1');

async function requireUser() {
  const user = await getUser();
  if (!user) throw new AppError(409, 'Ứng dụng chưa được thiết lập mật khẩu chủ.');
  return user;
}

async function checkMasterKey(kind, req, user) {
  const authKey = checkKey(req.body?.authKey);
  const attempt = await reserveAttempt(kind, req);
  if (!await verifyAuthKey(authKey, user.auth_hash)) {
    throw new AppError(403, 'Mật khẩu chủ không đúng.', { remaining: attempt.remaining });
  }
  await attempt.succeed();
}

export async function status(req, res) {
  const user = await getUser();
  res.json({
    initialized: Boolean(user),
    kdf: user ? JSON.parse(user.kdf) : null,
    online: config.online,
    needsSetupCode: !user && config.online,
  });
}

export async function setup(req, res) {
  if (config.online) {
    if (config.setupCode.length < 16) {
      throw new AppError(503, 'Máy chủ chưa khai báo SETUP_CODE (từ 16 ký tự). Xem hướng dẫn triển khai.');
    }
    const attempt = await reserveAttempt('setup', req);
    if (!safeEqual(req.body?.setupCode ?? '', config.setupCode)) throw new AppError(403, 'Mã thiết lập không đúng.');
    await attempt.succeed();
  }
  const body = req.body ?? {};
  const kdf = JSON.stringify(checkKdf(body.kdf));
  const wrapped = JSON.stringify(checkEnvelope(body.wrappedKey, 64));
  const recoveryWrapped = JSON.stringify(checkEnvelope(body.recoveryWrappedKey, 64));
  const authHash = await hashAuthKey(checkKey(body.authKey));
  const recoveryHash = await hashAuthKey(checkKey(body.recoveryKey));
  const now = Date.now();
  await (await getDb()).tx(async (t) => {
    const inserted = await t.run(
      `INSERT INTO users (id, kdf, auth_hash, wrapped_key, recovery_hash, recovery_wrapped_key, created_at, updated_at)
       VALUES (1, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT (id) DO NOTHING`,
      [kdf, authHash, wrapped, recoveryHash, recoveryWrapped, now, now],
    );
    if (Number(inserted) !== 1) throw new AppError(409, 'Ứng dụng đã được thiết lập trước đó.');
    await seed(t);
  });
  await startSession(res);
  res.status(201).json({ ok: true });
}

export async function login(req, res) {
  const user = await requireUser();
  await checkMasterKey('login', req, user);
  await startSession(res);
  res.json({ wrappedKey: JSON.parse(user.wrapped_key) });
}

// Hỏi lại mật khẩu chủ trước khi xem hoặc sao chép mật khẩu.
export async function verify(req, res) {
  await checkMasterKey('verify', req, await requireUser());
  res.json({ ok: true });
}

export async function recover(req, res) {
  const user = await requireUser();
  const recoveryKey = checkKey(req.body?.recoveryKey);
  const attempt = await reserveAttempt('recover', req);
  if (!await verifyAuthKey(recoveryKey, user.recovery_hash)) {
    throw new AppError(403, 'Mã khôi phục không đúng.', { remaining: attempt.remaining });
  }
  await attempt.succeed();
  await startSession(res, 'recovery'); // Phiên này chỉ được phép đặt lại mật khẩu chủ.
  res.json({ recoveryWrappedKey: JSON.parse(user.recovery_wrapped_key) });
}

async function replacePassword(res, next) {
  const kdf = JSON.stringify(checkKdf(next?.kdf));
  const wrapped = JSON.stringify(checkEnvelope(next.wrappedKey, 64));
  const authHash = await hashAuthKey(checkKey(next.authKey));
  await (await getDb()).tx(async (t) => {
    await t.run('UPDATE users SET kdf = ?, auth_hash = ?, wrapped_key = ?, updated_at = ? WHERE id = 1',
      [kdf, authHash, wrapped, Date.now()]);
    await t.run('DELETE FROM sessions'); // Đăng xuất mọi thiết bị khác.
  });
  await startSession(res);
  res.json({ ok: true });
}

export const reset = (req, res) => replacePassword(res, req.body?.next);

// Hai thao tác dưới đây cần mật khẩu chủ hiện tại, kể cả khi đang mở khóa.
export async function changePassword(req, res) {
  await checkMasterKey('verify', req, await requireUser());
  await replacePassword(res, req.body.next);
}

export async function changeRecovery(req, res) {
  await checkMasterKey('verify', req, await requireUser());
  const wrapped = JSON.stringify(checkEnvelope(req.body.recoveryWrappedKey, 64));
  const hash = await hashAuthKey(checkKey(req.body.recoveryKey));
  await (await getDb()).run('UPDATE users SET recovery_hash = ?, recovery_wrapped_key = ?, updated_at = ? WHERE id = 1',
    [hash, wrapped, Date.now()]);
  res.json({ ok: true });
}

// Gói khóa đã mã hóa, dùng để mở lại khóa dữ liệu khi đổi mật khẩu hoặc tạo mã khôi phục.
export async function keys(req, res) {
  const user = await requireUser();
  res.json({ kdf: JSON.parse(user.kdf), wrappedKey: JSON.parse(user.wrapped_key) });
}

export async function logout(req, res) {
  await endSession(req, res);
  res.json({ ok: true });
}

export const ping = (req, res) => res.json({ ok: true });
