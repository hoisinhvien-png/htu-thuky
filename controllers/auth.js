import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import {
  cleanDisplayName, cleanEmail, cleanUsername, createAccount, findUserRow, getUserRow, publicUser, suggestUsername,
} from '../services/accounts.js';
import { config } from '../services/config.js';
import { checkEnvelope, checkKdf, checkKey, hashAuthKey, randomToken, safeEqual, sha256, verifyAuthKey } from '../services/encryption.js';
import { AppError } from '../services/errors.js';
import { beginGoogle, finishGoogle, googleEnabled } from '../services/google.js';
import { reserveAttempt } from '../services/rate-limit.js';
import { publicApps } from '../services/seed.js';
import { currentUser, endSession, readCookie, startSession } from '../services/session.js';

const OAUTH_COOKIE = config.online ? '__Host-portal-oauth' : 'portal_oauth';
// Lax, vì cookie này phải đi kèm khi Google chuyển người dùng quay lại.
const oauthCookie = { httpOnly: true, sameSite: 'lax', secure: config.online, path: '/' };
const dummyHash = await hashAuthKey(randomToken());

const describe = (row) => ({ ...publicUser(row), hasVault: Boolean(row.wrapped_key), hasGoogle: Boolean(row.google_sub) });

export async function status(req, res) {
  const user = await currentUser(req);
  res.json({
    online: config.online,
    google: googleEnabled,
    signup: config.allowSignup,
    user: user ? describe(await getUserRow(user.id)) : null,
    ...(!user && { apps: publicApps }),
  });
}

async function serverSecret() {
  const db = await getDb();
  await db.run('INSERT INTO server_secrets (name, value) VALUES (?, ?) ON CONFLICT (name) DO NOTHING', ['prelogin', randomToken()]);
  return (await db.get('SELECT value FROM server_secrets WHERE name = ?', ['prelogin'])).value;
}

// Trả tham số Argon2id để trình duyệt dẫn xuất khóa. Tài khoản không tồn tại vẫn nhận một
// giá trị giả cố định, nên không dùng được chức năng này để dò xem ai có tài khoản.
export async function prelogin(req, res) {
  const user = await findUserRow(req.body?.identifier);
  if (user?.kdf) return res.json({ kdf: JSON.parse(user.kdf) });
  const text = String(req.body?.identifier ?? '').trim().toLowerCase();
  const salt = crypto.createHmac('sha256', await serverSecret()).update(text).digest().subarray(0, 16).toString('base64');
  return res.json({ kdf: { name: 'argon2id', memoryKiB: 65_536, iterations: 3, parallelism: 1, salt } });
}

async function readSecrets(body) {
  return {
    kdf: JSON.stringify(checkKdf(body?.kdf)),
    wrappedKey: JSON.stringify(checkEnvelope(body.wrappedKey, 64)),
    recoveryWrappedKey: JSON.stringify(checkEnvelope(body.recoveryWrappedKey, 64)),
    authHash: await hashAuthKey(checkKey(body.authKey)),
    recoveryHash: await hashAuthKey(checkKey(body.recoveryKey)),
  };
}

const requireSignup = () => { if (!config.allowSignup) throw new AppError(403, 'Trang này hiện không nhận đăng ký mới.'); };

// Kiểm tra trước ở bước một của biểu mẫu đăng ký, trước khi tạo mã khôi phục.
export async function checkAvailable(req, res) {
  requireSignup();
  await reserveAttempt('available', req, { limit: 100 });
  cleanDisplayName(req.body?.displayName);
  const email = cleanEmail(req.body?.email);
  if (await findUserRow(cleanUsername(req.body?.username))) throw new AppError(409, 'Tên đăng nhập này đã có người dùng.');
  if (email && await findUserRow(email)) throw new AppError(409, 'Email này đã có tài khoản. Hãy đăng nhập.');
  res.json({ ok: true });
}

export async function register(req, res) {
  requireSignup();
  const profile = {
    username: cleanUsername(req.body?.username), email: cleanEmail(req.body?.email), displayName: cleanDisplayName(req.body?.displayName),
  };
  const secrets = await readSecrets(req.body);
  await reserveAttempt('register', req, { limit: 30 });
  const id = await createAccount({ ...profile, secrets });
  await startSession(res, id);
  res.status(201).json({ user: describe(await getUserRow(id)) });
}

export async function login(req, res) {
  const authKey = checkKey(req.body?.authKey);
  const user = await findUserRow(req.body?.identifier);
  const subject = user?.id ?? sha256(String(req.body?.identifier ?? '').trim().toLowerCase());
  const network = await reserveAttempt('login-network', req, { limit: 50 });
  const attempt = await reserveAttempt('login', req, { subject });
  const correct = await verifyAuthKey(authKey, user?.auth_hash ?? dummyHash);
  if (!correct || !user?.auth_hash) {
    throw new AppError(403, 'Tên đăng nhập hoặc mật khẩu không đúng.', { remaining: attempt.remaining });
  }
  await attempt.succeed();
  await network.refund();
  await startSession(res, user.id);
  res.json({ wrappedKey: JSON.parse(user.wrapped_key), user: describe(user) });
}

async function checkPassword(req) {
  const user = await getUserRow(req.user.id);
  if (!user.auth_hash) throw new AppError(409, 'Tài khoản chưa có mật khẩu kho.');
  const authKey = checkKey(req.body?.authKey);
  const attempt = await reserveAttempt('verify', req, { subject: user.id });
  if (!await verifyAuthKey(authKey, user.auth_hash)) throw new AppError(403, 'Mật khẩu không đúng.', { remaining: attempt.remaining });
  await attempt.succeed();
  return user;
}

// Hỏi lại mật khẩu trước khi mở kho, xem hoặc sao chép mật khẩu.
export async function verify(req, res) {
  await checkPassword(req);
  res.json({ ok: true });
}

export async function recover(req, res) {
  const recoveryKey = checkKey(req.body?.recoveryKey);
  const user = await findUserRow(req.body?.identifier);
  const subject = user?.id ?? sha256(String(req.body?.identifier ?? '').trim().toLowerCase());
  const attempt = await reserveAttempt('recover', req, { subject });
  if (!await verifyAuthKey(recoveryKey, user?.recovery_hash ?? dummyHash) || !user?.recovery_hash) {
    throw new AppError(403, 'Tài khoản hoặc mã khôi phục không đúng.', { remaining: attempt.remaining });
  }
  await attempt.succeed();
  await startSession(res, user.id, 'recovery'); // Phiên này chỉ được phép đặt lại mật khẩu.
  res.json({ recoveryWrappedKey: JSON.parse(user.recovery_wrapped_key) });
}

async function replacePassword(req, res, next) {
  const kdf = JSON.stringify(checkKdf(next?.kdf));
  const wrapped = JSON.stringify(checkEnvelope(next.wrappedKey, 64));
  const authHash = await hashAuthKey(checkKey(next.authKey));
  await (await getDb()).tx(async (t) => {
    await t.run('UPDATE users SET kdf = ?, auth_hash = ?, wrapped_key = ?, updated_at = ? WHERE id = ?',
      [kdf, authHash, wrapped, Date.now(), req.user.id]);
    await t.run('DELETE FROM sessions WHERE user_id = ?', [req.user.id]); // Đăng xuất mọi thiết bị khác.
  });
  await startSession(res, req.user.id);
  res.json({ user: describe(await getUserRow(req.user.id)) });
}

export const reset = (req, res) => replacePassword(req, res, req.body?.next);

// Hai thao tác dưới đây cần mật khẩu hiện tại, kể cả khi đang đăng nhập.
export async function changePassword(req, res) {
  await checkPassword(req);
  await replacePassword(req, res, req.body.next);
}

export async function changeRecovery(req, res) {
  await checkPassword(req);
  const wrapped = JSON.stringify(checkEnvelope(req.body.recoveryWrappedKey, 64));
  const hash = await hashAuthKey(checkKey(req.body.recoveryKey));
  await (await getDb()).run('UPDATE users SET recovery_hash = ?, recovery_wrapped_key = ?, updated_at = ? WHERE id = ?',
    [hash, wrapped, Date.now(), req.user.id]);
  res.json({ ok: true });
}

// Người đăng ký bằng Google tạo mật khẩu kho khi cần lưu mật khẩu website lần đầu.
export async function createVault(req, res) {
  const s = await readSecrets(req.body);
  const changed = await (await getDb()).run(
    `UPDATE users SET kdf = ?, auth_hash = ?, wrapped_key = ?, recovery_hash = ?, recovery_wrapped_key = ?, updated_at = ?
     WHERE id = ? AND wrapped_key IS NULL`,
    [s.kdf, s.authHash, s.wrappedKey, s.recoveryHash, s.recoveryWrappedKey, Date.now(), req.user.id],
  );
  if (!Number(changed)) throw new AppError(409, 'Tài khoản đã có mật khẩu kho.');
  res.status(201).json({ ok: true });
}

// Gói khóa đã mã hóa, dùng để mở kho hoặc đổi mật khẩu.
export async function keys(req, res) {
  const user = await getUserRow(req.user.id);
  if (!user.wrapped_key) throw new AppError(409, 'Tài khoản chưa có mật khẩu kho.');
  res.json({ kdf: JSON.parse(user.kdf), wrappedKey: JSON.parse(user.wrapped_key) });
}

export async function updateProfile(req, res) {
  const displayName = cleanDisplayName(req.body?.displayName);
  const email = cleanEmail(req.body?.email);
  await (await getDb()).tx(async (t) => {
    if (email && await t.get('SELECT id FROM users WHERE email = ? AND id <> ?', [email, req.user.id])) {
      throw new AppError(409, 'Email này đã thuộc về tài khoản khác.');
    }
    await t.run('UPDATE users SET display_name = ?, email = ?, updated_at = ? WHERE id = ?', [displayName, email, Date.now(), req.user.id]);
  });
  res.json({ user: describe(await getUserRow(req.user.id)) });
}

export async function googleStart(req, res) {
  if (!googleEnabled) return res.redirect(302, '/index.html?google=off');
  let linkUserId = null;
  if (req.query.link === '1') {
    linkUserId = (await currentUser(req))?.id;
    if (!linkUserId) return res.redirect(302, '/index.html');
  }
  const { state, url } = await beginGoogle(req, linkUserId);
  res.cookie(OAUTH_COOKIE, state, { ...oauthCookie, maxAge: 10 * 60_000 });
  return res.redirect(302, url);
}

async function googleAccount(profile) {
  const db = await getDb();
  const known = await db.get('SELECT id FROM users WHERE google_sub = ?', [profile.sub]);
  if (profile.linkUserId) {
    if (known && known.id !== profile.linkUserId) return { error: 'used' };
    await db.run('UPDATE users SET google_sub = ?, updated_at = ? WHERE id = ?', [profile.sub, Date.now(), profile.linkUserId]);
    return { id: profile.linkUserId, result: 'linked' };
  }
  if (known) return { id: known.id };
  const email = cleanEmail(profile.email);
  // Không tự gộp theo email: email của tài khoản có sẵn chưa được xác minh nên có thể là của người khác khai.
  if (await findUserRow(email)) return { error: 'exists' };
  if (!config.allowSignup) return { error: 'closed' };
  return { id: await createAccount({ username: await suggestUsername(email), email, displayName: cleanDisplayName(profile.name.slice(0, 80)), googleSub: profile.sub }) };
}

export async function googleCallback(req, res) {
  const { state, code } = req.query;
  const expected = readCookie(req, OAUTH_COOKIE);
  res.clearCookie(OAUTH_COOKIE, oauthCookie);
  if (typeof state !== 'string' || typeof code !== 'string' || !expected || !safeEqual(state, expected)) {
    return res.redirect(302, '/index.html?google=failed');
  }
  let outcome;
  try {
    outcome = await googleAccount(await finishGoogle(req, state, code));
  } catch (err) {
    console.error(`Đăng nhập Google không thành công: ${err.name}: ${err.message}`);
    outcome = { error: 'failed' };
  }
  if (outcome.error) return res.redirect(302, `/index.html?google=${outcome.error}`);
  await startSession(res, outcome.id);
  return res.redirect(302, `/index.html${outcome.result ? `?google=${outcome.result}` : ''}`);
}

export async function googleUnlink(req, res) {
  const changed = await (await getDb()).run(
    'UPDATE users SET google_sub = NULL, updated_at = ? WHERE id = ? AND auth_hash IS NOT NULL', [Date.now(), req.user.id]);
  if (!Number(changed)) throw new AppError(409, 'Cần tạo mật khẩu trước khi gỡ Google, nếu không bạn sẽ không đăng nhập được nữa.');
  res.json({ user: describe(await getUserRow(req.user.id)) });
}

export async function logout(req, res) {
  await endSession(req, res);
  res.json({ ok: true });
}

export const ping = (req, res) => res.json({ ok: true });
