# Cổng truy cập số cá nhân

Tập hợp các website thường dùng vào một trang, kèm kho tài khoản và mật khẩu được mã hóa. Giao diện tiếng Việt, chữ lớn, dùng được trên máy tính, máy tính bảng và điện thoại.

## Chạy trên máy Windows

1. Cài [Node.js](https://nodejs.org) bản LTS (từ 22.13 trở lên).
2. Nhấp đúp vào `Khoi-dong.bat`. Lần đầu sẽ mất ít phút để cài đặt, sau đó trình duyệt tự mở `http://localhost:3000`.
3. Tạo mật khẩu chủ, rồi in hoặc chép lại **mã khôi phục**.

Hoặc dùng lệnh:

```
npm install
npm start
```

Bản trên máy chỉ mở được từ chính máy đó. Dữ liệu nằm trong `database/`, `uploads/` và `backups/`.

**Quên mật khẩu chủ và mất cả mã khôi phục thì không ai mở lại được dữ liệu.**

## Chức năng

- Trang chủ dạng ô lưới hoặc danh sách, tìm kiếm không cần gõ dấu, lọc theo nhóm.
- Thêm, sửa, xóa, kéo thả sắp xếp; tải logo hoặc chọn biểu tượng có sẵn.
- Xem, ẩn, sao chép tên đăng nhập và mật khẩu; tự xóa mật khẩu khỏi clipboard.
- Tự động khóa, đổi mật khẩu chủ, đặt lại bằng mã khôi phục.
- Sao lưu và khôi phục đã mã hóa; xuất, nhập danh sách shortcut không kèm mật khẩu.
- Giao diện sáng, tối; ba cỡ biểu tượng.

Chưa có (giai đoạn 3 của đặc tả): nhiều người dùng, xác thực hai yếu tố, bản Desktop.

## Đưa lên mạng (Vercel + PostgreSQL)

Vercel không giữ lại tệp trên ổ đĩa nên bản trực tuyến dùng PostgreSQL thay cho SQLite. Ứng dụng tự tạo bảng trong schema riêng tên `portal`.

1. Đẩy mã nguồn lên GitHub và nối kho mã với dự án Vercel. Nếu kho mã chứa thư mục này bên trong, đặt **Root Directory** trỏ vào đây.
2. Trong Vercel, mở **Settings > Environment Variables** và khai báo:

| Tên | Giá trị |
| --- | --- |
| `DATABASE_URL` | Chuỗi kết nối PostgreSQL |
| `DATABASE_CA_CERT` | Nội dung tệp `ca.pem` của máy chủ cơ sở dữ liệu |
| `SETUP_CODE` | Chuỗi bí mật tự đặt, từ 16 ký tự, để người lạ không thiết lập trước bạn |

3. Deploy, mở trang và thiết lập mật khẩu chủ ngay.

Không ghi các giá trị này vào mã nguồn. Bản trên máy và bản trực tuyến là hai kho riêng; chuyển dữ liệu bằng **Sao lưu** và **Khôi phục**.

## Kiến trúc và mã hóa

```
Mật khẩu chủ --Argon2id (64 MiB, 3 vòng)--> khóa gốc
   khóa gốc --HKDF--> khóa bọc        (không rời trình duyệt)
             \------> khóa xác thực   (gửi máy chủ, máy chủ chỉ lưu bản băm scrypt)
Khóa dữ liệu ngẫu nhiên 256 bit, được khóa bọc mã hóa rồi mới lưu
Mỗi tài khoản: AES-256-GCM, IV ngẫu nhiên và authentication tag riêng, gắn với đúng website
```

Mã hóa và giải mã chạy trong trình duyệt (`public/js/crypto.js`), khác với đặc tả vốn đặt ở máy chủ. Lý do: Vercel và nhà cung cấp cơ sở dữ liệu là bên thứ ba, nên họ chỉ được thấy bản mã.

| Thư mục | Nội dung |
| --- | --- |
| `server.js`, `routes/`, `controllers/` | Máy chủ Express |
| `services/` | Phiên đăng nhập, chống dò mật khẩu, kho tài khoản, sao lưu |
| `database/` | Lớp truy cập SQLite và PostgreSQL, cấu trúc bảng |
| `public/` | Giao diện; `vendor/` chứa sẵn Bootstrap, SortableJS, hash-wasm |
| `tests/` | Kiểm thử, chạy bằng `npm test` |

Bảng chính: `users`, `websites`, `credentials`, `settings`; bảng phụ: `site_groups`, `icons`, `sessions`, `login_attempts`.

## Giới hạn bảo mật

Không có hệ thống nào an toàn tuyệt đối. Những điều cần biết:

- Tên website, địa chỉ, mô tả và logo **không** được mã hóa trong cơ sở dữ liệu. Chỉ tên đăng nhập, mật khẩu và ghi chú tài khoản được mã hóa. Tệp sao lưu thì mã hóa toàn bộ.
- Máy nhiễm mã độc hoặc tiện ích trình duyệt xấu có thể đọc mật khẩu khi bạn đang mở khóa.
- Bản trực tuyến: ai chiếm được tài khoản GitHub hoặc Vercel có thể sửa mã trang để lấy mật khẩu chủ. Hãy bật xác thực hai yếu tố cho cả hai.
- Nếu cơ sở dữ liệu bị lộ, độ an toàn phụ thuộc vào độ mạnh của mật khẩu chủ.
- Trình duyệt chỉ cho xóa clipboard khi trang đang được chọn, và lịch sử clipboard của Windows (Windows + V) không bị xóa theo.
- Nhập sai mật khẩu chủ từ lần thứ 5 sẽ bị khóa tạm 1 phút, rồi 5 phút, 15 phút, 1 giờ, tính theo địa chỉ mạng.
