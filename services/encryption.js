// Phần mật mã phía máy chủ.
// Việc mã hóa AES-256-GCM và dẫn xuất khóa Argon2id nằm ở public/js/crypto.js, chạy trong
// trình duyệt. Máy chủ chỉ nhận bản mã, nên không có cách nào đọc được mật khẩu.
import crypto from 'node:crypto';
import { promisify } from 'node:util';
import { AppError } from './errors.js';

const scrypt = promisify(crypto.scrypt);

export const sha256 = (text) => crypto.createHash('sha256').update(text).digest('hex');
export const randomToken = () => crypto.randomBytes(32).toString('base64url');

export function safeEqual(a, b) {
  return crypto.timingSafeEqual(Buffer.from(sha256(String(a))), Buffer.from(sha256(String(b))));
}

// Khóa xác thực do trình duyệt gửi lên được băm thêm một lần trước khi lưu.
export async function hashAuthKey(authKey) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(authKey, salt, 32);
  return `${salt.toString('base64')}:${hash.toString('base64')}`;
}

export async function verifyAuthKey(authKey, stored) {
  const [salt, hash] = stored.split(':').map((part) => Buffer.from(part, 'base64'));
  return crypto.timingSafeEqual(await scrypt(authKey, salt, 32), hash);
}

function bytesOf(value) {
  if (typeof value !== 'string' || !/^[A-Za-z0-9+/]*={0,2}$/.test(value)) return -1;
  return Buffer.from(value, 'base64').length;
}

export function checkKey(value) {
  if (bytesOf(value) !== 32) throw new AppError(400, 'Khóa xác thực không hợp lệ.');
  return value;
}

// Bản mã phải có đủ nonce 12 byte, nội dung và authentication tag 16 byte.
export function checkEnvelope(value, maxBytes = 32_768) {
  const size = bytesOf(value?.ciphertext);
  if (bytesOf(value?.iv) !== 12 || bytesOf(value?.tag) !== 16 || size < 1 || size > maxBytes) {
    throw new AppError(400, 'Dữ liệu mã hóa không hợp lệ.');
  }
  return { iv: value.iv, ciphertext: value.ciphertext, tag: value.tag };
}

export function checkKdf(kdf) {
  const ok = kdf?.name === 'argon2id' && bytesOf(kdf.salt) === 16
    && Number.isInteger(kdf.memoryKiB) && kdf.memoryKiB >= 19_456 && kdf.memoryKiB <= 1_048_576
    && Number.isInteger(kdf.iterations) && kdf.iterations >= 2 && kdf.iterations <= 20
    && kdf.parallelism === 1;
  if (!ok) throw new AppError(400, 'Tham số Argon2id không hợp lệ.');
  const { name, salt, memoryKiB, iterations, parallelism } = kdf;
  return { name, salt, memoryKiB, iterations, parallelism };
}
