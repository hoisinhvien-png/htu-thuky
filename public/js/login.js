// Màn hình 1: thiết lập lần đầu, mở khóa và khôi phục khi quên mật khẩu chủ.
import { api } from './api.js';
import * as vault from './crypto.js';
import { state } from './state.js';
import { button, dateStamp, download, errorText, field, h, icon, passwordInput, toast } from './ui.js';

const MIN_LENGTH = 12;
const root = () => document.getElementById('app');

function screen(title, intro, form) {
  root().replaceChildren(h('main', { class: 'gate' },
    h('section', { class: 'gate-panel' },
      h('div', { class: 'gate-brand' }, h('img', { src: '/images/logo.svg', alt: '', width: 48, height: 48 }), h('span', {}, 'Cổng truy cập số cá nhân')),
      h('h1', {}, title), intro && h('p', { class: 'gate-intro' }, intro), form)));
  root().querySelector('[autofocus]')?.focus();
}

// Biểu mẫu chung: hiện lỗi ngay dưới ô nhập và báo đang xử lý trong lúc Argon2id chạy.
function gateForm(fields, submitLabel, onsubmit, extra) {
  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary btn-lg w-100' }, submitLabel);
  return h('form', {
    novalidate: true,
    onsubmit: async (event) => {
      event.preventDefault();
      error.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Đang xử lý…';
      await new Promise((r) => setTimeout(r, 30)); // Cho trình duyệt kịp vẽ lại nút.
      try {
        await onsubmit();
      } catch (err) {
        error.textContent = errorText(err);
      } finally {
        submit.disabled = false;
        submit.textContent = submitLabel;
      }
    },
  }, fields, error, submit, extra);
}

export function checkNewPassword(first, second) {
  if (first.length < MIN_LENGTH) throw new Error(`Mật khẩu chủ cần ít nhất ${MIN_LENGTH} ký tự. Gợi ý: ghép 4 từ không liên quan.`);
  if (new Set(first).size < 5) throw new Error('Mật khẩu này quá dễ đoán. Hãy dùng nhiều ký tự khác nhau hơn.');
  if (first.normalize('NFC') !== second.normalize('NFC')) throw new Error('Hai lần nhập mật khẩu chưa giống nhau.');
}

export function newPasswordFields() {
  const first = passwordInput({ autocomplete: 'new-password' });
  const second = passwordInput({ autocomplete: 'new-password' });
  return {
    nodes: [field('Mật khẩu chủ mới', first.group, `Ít nhất ${MIN_LENGTH} ký tự. Dễ nhớ và khó đoán: ghép 4 từ không liên quan.`), field('Nhập lại mật khẩu chủ mới', second.group)],
    read: () => { checkNewPassword(first.input.value, second.input.value); return first.input.value; },
    first: first.input,
  };
}

export async function passwordPackage(password, rawKey) {
  const kdf = vault.newKdf();
  const { kek, authKey } = await vault.fromPassword(password, kdf);
  return { kdf, authKey, wrappedKey: await vault.wrapKey(kek, rawKey) };
}

export async function recoveryPackage(code, rawKey) {
  const { kek, authKey } = await vault.fromRecoveryCode(code);
  return { recoveryKey: authKey, recoveryWrappedKey: await vault.wrapKey(kek, rawKey) };
}

export function recoveryCodeView(code) {
  const text = `CỔNG TRUY CẬP SỐ CÁ NHÂN - MÃ KHÔI PHỤC\r\n\r\n${code}\r\n\r\nDùng mã này để đặt lại mật khẩu chủ khi quên.\r\nAi có mã này đều mở được kho mật khẩu: hãy in ra và cất nơi an toàn.\r\n`;
  return h('div', {},
    h('div', { class: 'recovery-code', translate: 'no' }, code.split('-').map((part) => h('span', {}, part))),
    h('div', { class: 'button-row' },
      button('Tải về tệp', 'download', () => download(`ma-khoi-phuc-${dateStamp()}.txt`, text)),
      button('In ra giấy', 'printer', () => window.print())));
}

async function finish(rawKey, kdf, done) {
  state.kdf = kdf;
  state.key = await vault.importVaultKey(rawKey);
  rawKey.fill(0);
  await done();
}

function setupScreen(status, done) {
  const fields = newPasswordFields();
  fields.first.setAttribute('autofocus', '');
  const setupCode = passwordInput();
  const understood = h('input', { type: 'checkbox', class: 'form-check-input', id: 'understood' });
  screen('Tạo mật khẩu chủ', 'Đây là mật khẩu duy nhất bạn cần nhớ. Nó dùng để khóa và mở toàn bộ tài khoản lưu trong ứng dụng.', gateForm([
    status.needsSetupCode && field('Mã thiết lập', setupCode.group, 'Giá trị SETUP_CODE đã khai báo trên máy chủ.'),
    fields.nodes,
    h('div', { class: 'form-check notice' }, understood, h('label', { class: 'form-check-label', for: 'understood' },
      'Tôi hiểu: nếu quên mật khẩu chủ và mất cả mã khôi phục thì không ai mở lại được dữ liệu.')),
  ], 'Tiếp tục', async () => {
    const password = fields.read();
    if (!understood.checked) throw new Error('Vui lòng đánh dấu vào ô xác nhận phía trên.');
    const rawKey = vault.newVaultKey();
    const code = vault.newRecoveryCode();
    const body = { ...await passwordPackage(password, rawKey), ...await recoveryPackage(code, rawKey), setupCode: setupCode.input.value };
    recoveryScreen(code, async () => {
      await api('POST', '/auth/setup', body);
      await finish(rawKey, body.kdf, done);
    }, () => setupScreen(status, done));
  }));
}

function recoveryScreen(code, save, back) {
  const saved = h('input', { type: 'checkbox', class: 'form-check-input', id: 'saved' });
  screen('Cất giữ mã khôi phục', 'Mã này giúp bạn đặt lại mật khẩu chủ khi quên. Nó chỉ hiện một lần. Hãy in ra hoặc chép lại, không chụp gửi cho người khác.', gateForm([
    recoveryCodeView(code),
    h('div', { class: 'form-check notice' }, saved, h('label', { class: 'form-check-label', for: 'saved' }, 'Tôi đã cất mã khôi phục ở nơi an toàn.')),
  ], 'Hoàn tất', async () => {
    if (!saved.checked) throw new Error('Vui lòng cất mã khôi phục rồi đánh dấu vào ô xác nhận.');
    await save();
  }, button('Quay lại', null, back, 'btn-link w-100')));
}

function unlockScreen(status, done, message) {
  const password = passwordInput({ autocomplete: 'current-password', autofocus: true });
  screen('Mở khóa', message || 'Nhập mật khẩu chủ để xem các website và tài khoản của bạn.', gateForm(
    [field('Mật khẩu chủ', password.group)], 'Mở khóa', async () => {
      if (!password.input.value) throw new Error('Vui lòng nhập mật khẩu chủ.');
      const { kek, authKey } = await vault.fromPassword(password.input.value, status.kdf);
      const { wrappedKey } = await api('POST', '/auth/login', { authKey });
      await finish(await vault.unwrapKey(kek, wrappedKey), status.kdf, done);
    }, button('Quên mật khẩu chủ?', null, () => forgotScreen(status, done), 'btn-link w-100')));
}

function forgotScreen(status, done) {
  const code = h('input', { class: 'form-control code-input', autocomplete: 'off', spellcheck: 'false', autofocus: true, placeholder: 'XXXX-XXXX-…' });
  screen('Quên mật khẩu chủ', 'Nhập mã khôi phục 32 ký tự đã cất giữ khi thiết lập. Không có mã này thì dữ liệu không thể mở lại.', gateForm(
    [field('Mã khôi phục', code)], 'Kiểm tra mã', async () => {
      const { kek, authKey } = await vault.fromRecoveryCode(code.value);
      const { recoveryWrappedKey } = await api('POST', '/auth/recover', { recoveryKey: authKey });
      resetScreen(await vault.unwrapKey(kek, recoveryWrappedKey), done);
    }, button('Quay lại', null, () => unlockScreen(status, done), 'btn-link w-100')));
}

function resetScreen(rawKey, done) {
  const fields = newPasswordFields();
  fields.first.setAttribute('autofocus', '');
  screen('Đặt mật khẩu chủ mới', 'Mã khôi phục đúng. Dữ liệu của bạn vẫn còn nguyên.', gateForm(fields.nodes, 'Lưu mật khẩu mới', async () => {
    const next = await passwordPackage(fields.read(), rawKey);
    await api('POST', '/auth/reset', { next });
    await finish(rawKey, next.kdf, done);
    toast('Đã đặt mật khẩu chủ mới.');
  }));
}

export async function showGate(done) {
  if (!window.isSecureContext || !crypto.subtle) {
    screen('Không thể mở an toàn', 'Trình duyệt chỉ cho phép mã hóa trên địa chỉ localhost hoặc https. Hãy mở ứng dụng bằng một trong hai địa chỉ đó.', null);
    return;
  }
  try {
    const status = await api('GET', '/auth/status');
    state.online = status.online;
    const reason = sessionStorage.getItem('lock-reason');
    sessionStorage.removeItem('lock-reason');
    if (status.initialized) unlockScreen(status, done, reason);
    else setupScreen(status, done);
  } catch (err) {
    screen('Chưa kết nối được', err.message, button('Thử lại', 'arrow-clockwise', () => showGate(done), 'btn-primary btn-lg w-100'));
  }
}
