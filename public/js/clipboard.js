// Sao chép và tự xóa. Trình duyệt chỉ cho ghi clipboard khi trang đang được chọn,
// nên nếu người dùng đang ở tab khác thì việc xóa diễn ra ngay khi họ quay lại.
const FLAG = 'clipboard-dirty';
let timer;

async function clear() {
  if (!sessionStorage.getItem(FLAG)) return;
  try {
    await navigator.clipboard.writeText('');
    sessionStorage.removeItem(FLAG);
  } catch { /* Sẽ thử lại khi trang được chọn. */ }
}

export async function copy(text, secret, seconds) {
  await navigator.clipboard.writeText(text);
  clearTimeout(timer);
  sessionStorage.removeItem(FLAG);
  if (secret) {
    const due = Date.now() + seconds * 1000;
    sessionStorage.setItem(FLAG, String(due));
    timer = setTimeout(clear, seconds * 1000);
  }
}

export const clearNow = clear;
export function watchClipboard() {
  const check = () => { if (Number(sessionStorage.getItem(FLAG)) <= Date.now()) clear(); };
  window.addEventListener('focus', check);
  setInterval(check, 5000);
}
