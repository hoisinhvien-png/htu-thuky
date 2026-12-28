# Thư ký của bạn

Mỗi người có một tài khoản riêng, tập hợp các website thường dùng vào một trang, kèm kho mật khẩu được mã hóa. Giao diện tiếng Việt, chữ lớn, dùng được trên máy tính, máy tính bảng và điện thoại.

## Chạy trên máy Windows

1. Cài [Node.js](https://nodejs.org) bản LTS (từ 22.13 trở lên).
2. Nhấp đúp vào `Khoi-dong.bat`. Lần đầu sẽ mất ít phút để cài đặt, sau đó trình duyệt tự mở `http://localhost:3000`.
3. Bấm **Tạo tài khoản mới**, rồi in hoặc chép lại **mã khôi phục**.

Hoặc dùng lệnh:

```
npm install
npm start
```

Bản trên máy chỉ mở được từ chính máy đó. Dữ liệu nằm trong `database/`, `uploads/` và `backups/`.

**Quên mật khẩu và mất cả mã khôi phục thì không ai mở lại được các mật khẩu đã lưu.**

## Chức năng

- Trang chủ xem được khi chưa đăng nhập; muốn mở, thêm, sửa ứng dụng hay dùng Thư ký thì phải có tài khoản.
- Đăng ký, đăng nhập bằng tên đăng nhập, email hoặc Google. Dữ liệu của mỗi tài khoản tách biệt.
- Trang chủ dạng ô lưới hoặc danh sách, tìm kiếm không cần gõ dấu, lọc theo nhóm.
- Thêm, sửa, xóa, kéo thả sắp xếp; tải logo hoặc chọn biểu tượng có sẵn.
- Xem, ẩn, sao chép tên đăng nhập và mật khẩu; tự xóa mật khẩu khỏi clipboard.
- Tự động đăng xuất khi không sử dụng, đổi mật khẩu, đặt lại bằng mã khôi phục.
- Sao lưu và khôi phục đã mã hóa; xuất, nhập danh sách shortcut không kèm mật khẩu.
- Giao diện sáng, tối; ba cỡ biểu tượng.
- Thư ký công việc: tách câu nói tự nhiên thành danh sách việc, theo dõi, giao việc, nhắc hạn, xuất báo cáo Excel.

Chưa có: xác thực hai yếu tố, xác minh email, bản Desktop.

## Đưa lên mạng (Vercel + PostgreSQL)

Vercel không giữ lại tệp trên ổ đĩa nên bản trực tuyến dùng PostgreSQL thay cho SQLite. Ứng dụng tự tạo bảng trong schema riêng tên `portal`.

1. Nối kho mã GitHub với dự án Vercel. Mỗi thay đổi trên nhánh `main` được Vercel tự dựng và đưa lên trang.
2. Trong Vercel, mở **Settings > Environment Variables** và khai báo:

| Tên | Bắt buộc | Giá trị |
| --- | --- | --- |
| `DATABASE_URL` | Có | Chuỗi kết nối PostgreSQL |
| `DATABASE_CA_CERT` | Có | Nội dung tệp `ca.pem` của máy chủ cơ sở dữ liệu |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Không | Bật nút đăng nhập Google |
| `ALLOW_SIGNUP` | Không | Đặt `0` để ngừng nhận đăng ký mới |
| `CRON_SECRET`, `SMTP_USER`, `SMTP_PASS` | Không | Email nhắc việc của Thư ký |

3. Khai báo xong thì chọn **Redeploy** để giá trị mới có hiệu lực.

**Đăng nhập Google:** trong [Google Cloud](https://console.cloud.google.com/apis/credentials), tạo OAuth client ID loại *Web application* và thêm Authorized redirect URI `https://<tên miền>/api/auth/google/callback`.

Mặc định ai có địa chỉ trang cũng đăng ký được.

Không ghi các giá trị này vào mã nguồn. Bản trên máy và bản trực tuyến là hai kho riêng; chuyển dữ liệu bằng **Sao lưu** và **Khôi phục**.

## Kiến trúc và mã hóa

```
Mật khẩu tài khoản --Argon2id (64 MiB, 3 vòng)--> khóa gốc
   khóa gốc --HKDF--> khóa bọc        (không rời trình duyệt)
             \------> khóa xác thực   (gửi máy chủ, máy chủ chỉ lưu bản băm scrypt)
Mỗi tài khoản có khóa dữ liệu ngẫu nhiên 256 bit, được khóa bọc mã hóa rồi mới lưu
Mỗi tài khoản: AES-256-GCM, IV ngẫu nhiên và authentication tag riêng, gắn với đúng website
```

Mã hóa và giải mã chạy trong trình duyệt (`public/js/crypto.js`), khác với đặc tả vốn đặt ở máy chủ. Lý do: Vercel và nhà cung cấp cơ sở dữ liệu là bên thứ ba, nên họ chỉ được thấy bản mã.

Tài khoản đăng ký bằng Google không có mật khẩu, nên tạo thêm một **mật khẩu kho** khi lưu mật khẩu website lần đầu. Google không mở được kho này.

| Thư mục | Nội dung |
| --- | --- |
| `server.js`, `routes/`, `controllers/` | Máy chủ Express |
| `services/` | Phiên đăng nhập, chống dò mật khẩu, kho tài khoản, sao lưu |
| `database/` | Lớp truy cập SQLite và PostgreSQL, cấu trúc bảng |
| `public/` | Giao diện; `vendor/` chứa sẵn Bootstrap, SortableJS, hash-wasm |
| `tests/` | Kiểm thử, chạy bằng `npm test` |

Bảng chính: `users`, `websites`, `credentials`, `settings`; bảng phụ: `site_groups`, `icons`, `sessions`, `login_attempts`, `oauth_states`, `server_secrets`, `migrations`. Cấu trúc bảng tự nâng cấp khi khởi động (`database/schema.js`).

## Giới hạn bảo mật

Không có hệ thống nào an toàn tuyệt đối. Những điều cần biết:

- Tên website, địa chỉ, mô tả và logo **không** được mã hóa trong cơ sở dữ liệu. Chỉ tên đăng nhập, mật khẩu và ghi chú tài khoản được mã hóa. Tệp sao lưu thì mã hóa toàn bộ, nhưng không gồm dữ liệu Thư ký.
- Nội dung công việc trong Thư ký **không** được mã hóa, vì máy chủ cần đọc để nhắc việc và chia sẻ với người được giao. Đừng ghi mật khẩu vào đó.
- Máy nhiễm mã độc hoặc tiện ích trình duyệt xấu có thể đọc mật khẩu khi bạn đang mở khóa.
- Bản trực tuyến: ai chiếm được tài khoản GitHub hoặc Vercel có thể sửa mã trang để lấy mật khẩu người dùng. Hãy bật xác thực hai yếu tố cho cả hai.
- Nếu cơ sở dữ liệu bị lộ, độ an toàn phụ thuộc vào độ mạnh của mật khẩu từng người.
- Trình duyệt chỉ cho xóa clipboard khi trang đang được chọn, và lịch sử clipboard của Windows (Windows + V) không bị xóa theo.
- Email người dùng khai chưa được xác minh.
- Nhập sai mật khẩu từ lần thứ 5 sẽ bị khóa tạm 1 phút, rồi 5 phút, 15 phút, 1 giờ, tính theo tài khoản và địa chỉ mạng.
