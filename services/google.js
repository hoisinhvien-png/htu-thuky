// Đăng nhập Google (OAuth 2.0, authorization code + PKCE). Client secret chỉ nằm trên máy chủ.
import crypto from 'node:crypto';
import { getDb } from '../database/db.js';
import { config } from './config.js';
import { randomToken, sha256 } from './encryption.js';
import { AppError } from './errors.js';

const TEN_MINUTES = 10 * 60_000;
export const googleEnabled = Boolean(config.googleId && config.googleSecret);
const redirectUri = (req) => `${config.online ? 'https' : 'http'}://${req.headers.host}/api/auth/google/callback`;

export async function beginGoogle(req, linkUserId) {
  const db = await getDb();
  const [state, verifier, nonce] = [randomToken(), randomToken(), randomToken()];
  const now = Date.now();
  await db.run('DELETE FROM oauth_states WHERE expires_at < ?', [now]);
  await db.run('INSERT INTO oauth_states (state_hash, verifier, nonce, link_user_id, expires_at) VALUES (?, ?, ?, ?, ?)',
    [sha256(state), verifier, nonce, linkUserId, now + TEN_MINUTES]);
  const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
  url.search = new URLSearchParams({
    client_id: config.googleId, redirect_uri: redirectUri(req), response_type: 'code', scope: 'openid email profile',
    state, nonce, code_challenge: crypto.createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256',
    prompt: 'select_account',
  });
  return { state, url: url.toString() };
}

export async function finishGoogle(req, state, code) {
  const db = await getDb();
  // Xóa ngay khi đọc để mỗi state chỉ dùng được một lần.
  const saved = await db.get('DELETE FROM oauth_states WHERE state_hash = ? RETURNING verifier, nonce, link_user_id, expires_at', [sha256(state)]);
  if (!saved || saved.expires_at < Date.now()) throw new AppError(400, 'Phiên đăng nhập Google đã hết hạn.');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    body: new URLSearchParams({
      code, client_id: config.googleId, client_secret: config.googleSecret,
      redirect_uri: redirectUri(req), grant_type: 'authorization_code', code_verifier: saved.verifier,
    }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) throw new AppError(502, 'Google từ chối đăng nhập.');
  // id_token nhận trực tiếp từ Google qua TLS nên theo chuẩn OpenID Connect không cần kiểm tra chữ ký.
  const claims = JSON.parse(Buffer.from((await res.json()).id_token.split('.')[1], 'base64url'));
  const valid = ['https://accounts.google.com', 'accounts.google.com'].includes(claims.iss)
    && claims.aud === config.googleId && claims.exp * 1000 > Date.now() && claims.nonce === saved.nonce
    && claims.sub && claims.email && claims.email_verified === true;
  if (!valid) throw new AppError(502, 'Thông tin Google trả về không hợp lệ.');
  return { sub: String(claims.sub), email: claims.email, name: claims.name || claims.email.split('@')[0], linkUserId: saved.link_user_id };
}
