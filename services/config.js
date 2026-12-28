// Cấu hình đọc từ biến môi trường. Không bao giờ in các giá trị này ra log.
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
try {
  process.loadEnvFile(path.join(ROOT, '.env'));
} catch {
  // Không có tệp .env thì dùng giá trị mặc định.
}

const online = Boolean(process.env.VERCEL) || process.env.ONLINE_MODE === '1';

export const config = {
  online,
  port: Number(process.env.PORT) || 3000,
  databaseUrl: process.env.DATABASE_URL || '',
  databaseCa: (process.env.DATABASE_CA_CERT || '').replace(/\\n/g, '\n'),
  allowSignup: process.env.ALLOW_SIGNUP !== '0',
  googleId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
  googleSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
  dataDir: process.env.PORTAL_DATA_DIR || ROOT,
};
