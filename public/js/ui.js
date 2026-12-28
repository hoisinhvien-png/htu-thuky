// Các hàm dựng giao diện. Nội dung luôn được gán bằng textContent, không dùng innerHTML,
// nên tên website hay ghi chú chứa mã HTML cũng chỉ hiện ra như chữ thường (chống XSS).
export function h(tag, props = {}, ...children) {
  const el = document.createElement(tag);
  for (const [name, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) el.addEventListener(name.slice(2), value);
    else if (name === 'value' || name === 'checked') el[name] = value;
    else el.setAttribute(name, value === true ? '' : value);
  }
  el.append(...children.flat(Infinity).filter((c) => c !== null && c !== undefined && c !== false));
  return el;
}

export const icon = (name) => h('i', { class: `bi bi-${name}`, 'aria-hidden': 'true' });

export const brand = (cls) => h('div', { class: cls }, h('img', { src: '/images/logo.svg', alt: '', width: 48, height: 48 }),
  h('span', { class: 'wordmark', role: 'img', 'aria-label': 'Thư ký của bạn' }, h('span', {}, 'THƯ KÝ'), h('span', {}, 'CỦA BẠN')));

export function button(label, iconName, onclick, cls = 'btn-outline-primary', props = {}) {
  return h('button', { type: 'button', class: `btn ${cls}`, onclick, ...props }, iconName && icon(iconName), label && h('span', {}, label));
}

let fieldId = 0;
export function field(label, input, hint) {
  const id = `f${++fieldId}`;
  const control = input.matches('input,select,textarea') ? input : input.querySelector('input,select,textarea');
  control.id = id;
  if (hint) control.setAttribute('aria-describedby', `${id}h`);
  return h('div', { class: 'field' }, h('label', { for: id, class: 'form-label' }, label), input,
    hint && h('div', { id: `${id}h`, class: 'form-text' }, hint));
}

export function passwordInput(props = {}) {
  const input = h('input', { type: 'password', class: 'form-control', autocomplete: 'off', spellcheck: 'false', ...props });
  const toggle = button('', 'eye', () => {
    const show = input.type === 'password';
    input.type = show ? 'text' : 'password';
    toggle.replaceChildren(icon(show ? 'eye-slash' : 'eye'));
    toggle.setAttribute('aria-label', show ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
  }, 'btn-outline-secondary', { 'aria-label': 'Hiện mật khẩu' });
  return { input, group: h('div', { class: 'input-group' }, input, toggle) };
}

export function toast(message, kind = 'ok') {
  const el = h('div', { class: `toast-item ${kind}` }, icon(kind === 'ok' ? 'check-circle-fill' : 'exclamation-triangle-fill'), h('span', {}, message));
  document.getElementById('toasts').append(el);
  setTimeout(() => el.remove(), kind === 'ok' ? 4000 : 8000);
}

export function errorText(err) {
  const wait = err.body?.retryAfter;
  if (wait) return `${err.message} Còn khoảng ${wait > 90 ? `${Math.ceil(wait / 60)} phút` : `${wait} giây`}.`;
  if (err.body?.remaining !== undefined) {
    return err.body.remaining ? `${err.message} Còn ${err.body.remaining} lần thử trước khi bị khóa tạm.` : `${err.message} Bạn đã bị khóa tạm thời.`;
  }
  return err.message;
}

// Chạy một thao tác: khóa nút bấm trong lúc chờ và hiện lỗi nếu có.
export async function run(target, job, showError = (text) => toast(text, 'error')) {
  if (target?.disabled) return;
  if (target) target.disabled = true;
  try {
    await job();
  } catch (err) {
    if (err.status !== 401) showError(errorText(err));
  } finally {
    if (target) target.disabled = false;
  }
}

export function modal(title, body, footer = [], { size = '', onclose } = {}) {
  const el = h('div', { class: 'modal fade', tabindex: '-1', 'aria-label': title },
    h('div', { class: `modal-dialog modal-dialog-scrollable modal-fullscreen-sm-down ${size}` },
      h('div', { class: 'modal-content' },
        h('div', { class: 'modal-header' }, h('h2', { class: 'modal-title' }, title),
          h('button', { type: 'button', class: 'btn-close', 'data-bs-dismiss': 'modal', 'aria-label': 'Đóng' })),
        h('div', { class: 'modal-body' }, body),
        footer.length ? h('div', { class: 'modal-footer' }, footer) : null)));
  document.body.append(el);
  const instance = new window.bootstrap.Modal(el, { backdrop: 'static' });
  const closed = new Promise((resolve) => {
    el.addEventListener('hidden.bs.modal', () => { instance.dispose(); el.remove(); onclose?.(); resolve(); });
  });
  el.addEventListener('shown.bs.modal', () => el.querySelector('[autofocus]')?.focus());
  instance.show();
  // Đợi hiệu ứng mở xong mới đóng, nếu không Bootstrap sẽ bỏ qua lệnh đóng.
  const hide = () => { if (el.classList.contains('show') && !instance._isTransitioning) instance.hide(); else el.addEventListener('shown.bs.modal', () => instance.hide(), { once: true }); };
  return { el, hide, closed };
}

export async function confirmBox(title, message, yes, cls = 'btn-danger') {
  let answer = false;
  const box = modal(title, h('p', { class: 'mb-0' }, message), [
    button('Không, quay lại', null, () => box.hide(), 'btn-outline-secondary'),
    button(yes, null, () => { answer = true; box.hide(); }, cls),
  ]);
  await box.closed;
  return answer;
}

export function download(name, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/octet-stream' }));
  h('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export const dateStamp = () => {
  const d = new Date();
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
};
