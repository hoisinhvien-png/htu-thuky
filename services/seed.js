// Shortcut ban đầu theo đặc tả. Không kèm tài khoản hay mật khẩu mẫu.
import crypto from 'node:crypto';
import { insertSite } from './password-manager.js';

const GROUPS = ['Công việc', 'Cá nhân', 'Giáo dục', 'Chính phủ điện tử', 'AI'];
const SITES = [
  ['Google Drive', 'https://drive.google.com/', 'Lưu trữ tệp trực tuyến', 'Cá nhân', 'bi:cloud-fill', '#2563c9'],
  ['Gmail', 'https://mail.google.com/', 'Hộp thư điện tử (email)', 'Cá nhân', 'bi:envelope-fill', '#c5372c'],
  ['Google Lịch', 'https://calendar.google.com/', 'Lịch làm việc và lịch hẹn', 'Cá nhân', 'bi:calendar-event-fill', '#0f5c6e'],
  ['Zalo', 'https://chat.zalo.me/', 'Nhắn tin trên trình duyệt', 'Cá nhân', 'bi:chat-dots-fill', '#2563c9'],
  ['ChatGPT', 'https://chatgpt.com/', 'Trợ lý trí tuệ nhân tạo', 'AI', 'bi:openai', '#0b7a5f'],
  ['Sổ tay Đảng viên', 'https://sotaydangvien.dcs.vn/', 'Sổ tay đảng viên điện tử', 'Công việc', 'bi:book-fill', '#b3261e'],
  ['Quản lý hồ sơ công việc', '', 'Hồ sơ và công việc cơ quan', 'Công việc', 'bi:briefcase-fill', '#8a5a00'],
  ['Quản lý viên chức HTU', 'https://vtvl.htu.edu.vn/', 'Hệ thống quản lý viên chức', 'Giáo dục', 'bi:person-badge-fill', '#0f5c6e'],
  ['Cổng dịch vụ công', 'https://dichvucong.gov.vn/', 'Dịch vụ công quốc gia', 'Chính phủ điện tử', 'bi:bank2', '#7b2d43'],
  ['Bình dân học vụ số', 'https://cbcc.binhdanhocvuso.gov.vn/', 'Hệ thống của Ban Tổ chức Trung ương', 'Giáo dục', 'bi:mortarboard-fill', '#2563c9'],
  ['Dịch vụ công Đảng CSVN', 'https://dichvucong.dcs.vn/', 'Dịch vụ công của Đảng', 'Chính phủ điện tử', 'bi:file-earmark-text-fill', '#b3261e'],
];

// Danh sách xem trước trên trang chủ cho người chưa đăng nhập. Không kèm địa chỉ, vì phải đăng nhập mới mở được.
export const publicApps = {
  groups: GROUPS.map((name) => ({ id: name, name })),
  sites: SITES.filter(([, url]) => url).map(([name, , description, groupId, icon, color]) => ({ id: name, name, url: '', description, groupId, icon, color })),
};

export async function seed(db, userId) {
  const ids = {};
  for (const [position, name] of GROUPS.entries()) {
    ids[name] = crypto.randomUUID();
    await db.run('INSERT INTO site_groups (id, user_id, name, position) VALUES (?, ?, ?, ?)', [ids[name], userId, name, position]);
  }
  for (const [position, [name, url, description, group, icon, color]] of SITES.entries()) {
    await insertSite(db, userId, { id: crypto.randomUUID(), name, url, description, groupId: ids[group], icon, color }, position);
  }
}
