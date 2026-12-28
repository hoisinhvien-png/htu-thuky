import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import authRoutes from './routes/auth.js';
import secretaryRoutes from './routes/secretary.js';
import settingsRoutes from './routes/settings.js';
import websiteRoutes from './routes/websites.js';
import { config, ROOT } from './services/config.js';
import { AppError } from './services/errors.js';
import { SECURITY_HEADERS } from './services/security-headers.js';

const app = express();
app.disable('x-powered-by');
if (process.env.VERCEL) app.set('trust proxy', 1); // Vercel tự ghi địa chỉ IP thật của khách.

app.use((req, res, next) => {
  for (const [name, value] of Object.entries(SECURITY_HEADERS)) {
    if (name !== 'Strict-Transport-Security' || config.online) res.set(name, value);
  }
  next();
});

// Bản cục bộ chỉ trả lời đúng địa chỉ máy này (chống DNS rebinding).
app.use((req, res, next) => {
  const host = (req.headers.host || '').replace(/:\d+$/, '');
  if (!config.online && !['localhost', '127.0.0.1'].includes(host)) throw new AppError(403, 'Địa chỉ truy cập không được phép.');
  next();
});

app.use(express.static(path.join(ROOT, 'public')));
// Trên Vercel, tệp tĩnh do CDN trả về nên trang gốc phải được chuyển tới tệp HTML.
app.get('/', (req, res) => res.redirect(302, '/index.html'));

// Chống CSRF: ngoài cookie SameSite=Strict, yêu cầu ghi phải có tiêu đề riêng và đúng nguồn gốc.
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!['GET', 'HEAD'].includes(req.method)) {
    const { origin } = req.headers;
    const sameOrigin = !origin || (URL.canParse(origin) && new URL(origin).host === req.headers.host);
    if (req.headers['x-portal'] !== '1' || !sameOrigin) throw new AppError(403, 'Yêu cầu bị từ chối.');
  }
  next();
});
app.use('/api/settings/restore', express.json({ limit: '60mb' }));
app.use('/api/settings/backup', express.json({ limit: '60mb' }));
app.use('/api', express.json({ limit: '500kb' }));

app.use('/api/auth', authRoutes);
app.use('/api/websites', websiteRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/secretary', secretaryRoutes);

app.use((req, res) => res.status(404).json({ error: 'Không tìm thấy nội dung.' }));

app.use((err, req, res, next) => {
  if (res.headersSent) return next(err);
  if (err instanceof AppError) return res.status(err.status).json({ error: err.message, ...err.extra });
  if (err.status === 413) return res.status(413).json({ error: 'Dữ liệu gửi lên quá lớn.' });
  if (err.status >= 400 && err.status < 500) return res.status(400).json({ error: 'Yêu cầu không hợp lệ.' });
  // Chỉ ghi loại lỗi và thông báo, không ghi nội dung yêu cầu.
  console.error(`Lỗi ${req.method} ${req.baseUrl || ''}: ${err.code || err.name}: ${err.message}`);
  return res.status(500).json({ error: 'Máy chủ gặp lỗi. Vui lòng thử lại.' });
});

// So sánh không phân biệt hoa thường vì Windows có thể ghi ổ đĩa là "d:" hoặc "D:".
const isMain = process.argv[1]
  && path.resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain && !process.env.VERCEL) {
  const address = `http://localhost:${config.port}`;
  const server = app.listen(config.port, '127.0.0.1', (err) => {
    if (err) return;
    console.log(`\n  Cổng truy cập số cá nhân đang chạy: ${address}\n  Giữ cửa sổ này mở. Nhấn Ctrl+C để dừng.\n`);
    if (process.env.OPEN_BROWSER === '1' && process.platform === 'win32') {
      spawn('cmd', ['/c', 'start', '', address], { detached: true, stdio: 'ignore' }).unref();
    }
  });
  server.on('error', (err) => {
    console.error(err.code === 'EADDRINUSE'
      ? `Cổng ${config.port} đang được dùng. Có thể ứng dụng đã chạy sẵn: hãy mở ${address}, hoặc đổi PORT trong tệp .env.`
      : `Không khởi động được: ${err.message}`);
    process.exit(1);
  });
}

export default app;
