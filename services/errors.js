// Lỗi có thông báo an toàn để hiển thị cho người dùng.
export class AppError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}
