// Toàn bộ việc mã hóa/giải mã diễn ra ở đây, trong trình duyệt của người dùng.
//
//   Mật khẩu chủ --Argon2id--> khóa gốc --HKDF--> khóa bọc (KEK, không rời trình duyệt)
//                                           \---> khóa xác thực (gửi máy chủ để đăng nhập)
//   Khóa dữ liệu (DEK, ngẫu nhiên 256 bit) được KEK bọc lại rồi mới lưu.
//   Mỗi tài khoản được DEK mã hóa AES-256-GCM với IV ngẫu nhiên và tag riêng.
const encoder = new TextEncoder();
const decoder = new TextDecoder();
const AES = 'AES-GCM';
const KDF_DEFAULT = { name: 'argon2id', memoryKiB: 65_536, iterations: 3, parallelism: 1 };
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Base32 Crockford, không có I L O U

export const randomBytes = (n) => crypto.getRandomValues(new Uint8Array(n));

export function toBase64(bytes) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
export const fromBase64 = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

export const newKdf = () => ({ ...KDF_DEFAULT, salt: toBase64(randomBytes(16)) });

async function expand(secret, purpose) {
  const base = await crypto.subtle.importKey('raw', secret, 'HKDF', false, ['deriveBits', 'deriveKey']);
  const params = (info) => ({ name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode(info) });
  const kek = await crypto.subtle.deriveKey(params(`pdp/${purpose}/wrap`), base, { name: AES, length: 256 }, false, ['encrypt', 'decrypt']);
  const auth = await crypto.subtle.deriveBits(params(`pdp/${purpose}/auth`), base, 256);
  return { kek, authKey: toBase64(new Uint8Array(auth)) };
}

export async function fromPassword(password, kdf) {
  // Không chấp nhận tham số yếu hơn mức tối thiểu, dù máy chủ có gửi gì.
  if (kdf.name !== 'argon2id' || kdf.memoryKiB < 19_456 || kdf.iterations < 2) throw new Error('Tham số khóa không an toàn.');
  const root = await window.hashwasm.argon2id({
    password: password.normalize('NFC'), // Cùng một chữ tiếng Việt có thể được gõ bằng nhiều mã khác nhau.
    salt: fromBase64(kdf.salt),
    memorySize: kdf.memoryKiB,
    iterations: kdf.iterations,
    parallelism: kdf.parallelism,
    hashLength: 32,
    outputType: 'binary',
  });
  const keys = await expand(root, 'master');
  root.fill(0);
  return keys;
}

export function newRecoveryCode() {
  const chars = [...randomBytes(32)].map((b) => ALPHABET[b & 31]).join(''); // 160 bit
  return chars.match(/.{4}/g).join('-');
}

export function fromRecoveryCode(code) {
  const clean = code.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');
  if (clean.length !== 32) throw new Error('Mã khôi phục phải có đủ 32 ký tự.');
  return expand(encoder.encode(clean), 'recovery');
}

export async function encryptBytes(key, bytes, context) {
  const iv = randomBytes(12);
  const out = new Uint8Array(await crypto.subtle.encrypt({ name: AES, iv, additionalData: encoder.encode(context) }, key, bytes));
  return { iv: toBase64(iv), ciphertext: toBase64(out.subarray(0, -16)), tag: toBase64(out.subarray(-16)) };
}

export async function decryptBytes(key, envelope, context) {
  const body = fromBase64(envelope.ciphertext);
  const joined = new Uint8Array(body.length + 16);
  joined.set(body);
  joined.set(fromBase64(envelope.tag), body.length);
  return new Uint8Array(await crypto.subtle.decrypt(
    { name: AES, iv: fromBase64(envelope.iv), additionalData: encoder.encode(context) }, key, joined));
}

// "context" gắn bản mã với đúng vị trí của nó: không thể tráo mật khẩu giữa hai website.
export const encryptJson = (key, value, context) => encryptBytes(key, encoder.encode(JSON.stringify(value)), context);
export const decryptJson = async (key, envelope, context) => JSON.parse(decoder.decode(await decryptBytes(key, envelope, context)));

export const newVaultKey = () => randomBytes(32);
export const wrapKey = (kek, raw) => encryptBytes(kek, raw, 'vault-key');
export const unwrapKey = (kek, envelope) => decryptBytes(kek, envelope, 'vault-key');
export const importVaultKey = (raw) => crypto.subtle.importKey('raw', raw, AES, false, ['encrypt', 'decrypt']);
