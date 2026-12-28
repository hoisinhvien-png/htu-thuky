// Màn hình 1: đăng nhập, đăng ký và đặt lại mật khẩu bằng mã khôi phục.
import { api } from './api.js';
import * as vault from './crypto.js';
import { state } from './state.js';
import { brand, button, dateStamp, download, errorText, field, h, icon, passwordInput, toast } from './ui.js';

const MIN_LENGTH = 8;
const root = () => document.getElementById('app');

function screen(title, intro, form) {
  root().replaceChildren(h('main', { class: 'gate' },
    h('section', { class: 'gate-panel' },
      brand('gate-brand'),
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
  if (first.length < MIN_LENGTH) throw new Error(`Mật khẩu cần ít nhất ${MIN_LENGTH} ký tự. Gợi ý: ghép 4 từ không liên quan.`);
  if (new Set(first).size < 5) throw new Error('Mật khẩu này quá dễ đoán. Hãy dùng nhiều ký tự khác nhau hơn.');
  if (first.normalize('NFC') !== second.normalize('NFC')) throw new Error('Hai lần nhập mật khẩu chưa giống nhau.');
}

export function newPasswordFields(label = 'Mật khẩu mới') {
  const first = passwordInput({ autocomplete: 'new-password' });
  const second = passwordInput({ autocomplete: 'new-password' });
  return {
    nodes: [field(label, first.group, `Ít nhất ${MIN_LENGTH} ký tự. Dễ nhớ và khó đoán: ghép 4 từ không liên quan.`), field('Nhập lại mật khẩu', second.group)],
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
  const text = `THƯ KÝ CỦA BẠN - MÃ KHÔI PHỤC\r\n\r\n${code}\r\n\r\nDùng mã này để đặt lại mật khẩu khi quên.\r\nAi có mã này đều mở được kho mật khẩu: hãy in ra và cất nơi an toàn.\r\n`;
  return h('div', {},
    h('div', { class: 'recovery-code', translate: 'no' }, code.split('-').map((part) => h('span', {}, part))),
    h('div', { class: 'button-row' },
      button('Tải về tệp', 'download', () => download(`ma-khoi-phuc-${dateStamp()}.txt`, text)),
      button('In ra giấy', 'printer', () => window.print())));
}

const LAST_USER = 'last-user';
const GOOGLE_MESSAGES = {
  off: 'Trang này chưa bật đăng nhập Google. Hãy dùng tên đăng nhập và mật khẩu.',
  failed: 'Đăng nhập Google không thành công. Vui lòng thử lại.',
  used: 'Tài khoản Google này đã liên kết với một tài khoản khác.',
  exists: 'Email của tài khoản Google này đã có tài khoản ở đây. Hãy đăng nhập bằng mật khẩu, rồi liên kết Google trong Cài đặt.',
  closed: 'Trang này hiện không nhận đăng ký mới.',
};

async function finish(rawKey, user, done) {
  state.user = user;
  state.key = await vault.importVaultKey(rawKey);
  rawKey.fill(0);
  localStorage.setItem(LAST_USER, user.username);
  await done();
}

const googleButton = (label) => h('a', { class: 'btn btn-outline-primary btn-lg w-100', href: '/api/auth/google' }, icon('google'), h('span', {}, label));
const homeButton = (status) => button('Về trang chủ', 'arrow-left', () => status.home(), 'btn-link w-100');
const separator = () => h('div', { class: 'gate-or' }, 'hoặc');

function loginScreen(status, done, message) {
  const identifier = h('input', { class: 'form-control', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', value: localStorage.getItem(LAST_USER) || '' });
  const password = passwordInput({ autocomplete: 'current-password' });
  (identifier.value ? password.input : identifier).setAttribute('autofocus', '');
  screen('Đăng nhập', message || 'Mở các ứng dụng và tài khoản của riêng bạn.', h('div', {},
    gateForm([field('Tên đăng nhập hoặc email', identifier), field('Mật khẩu', password.group)], 'Đăng nhập', async () => {
      if (!identifier.value.trim() || !password.input.value) throw new Error('Vui lòng nhập tên đăng nhập và mật khẩu.');
      const { kdf } = await api('POST', '/auth/prelogin', { identifier: identifier.value });
      const { kek, authKey } = await vault.fromPassword(password.input.value, kdf);
      const { wrappedKey, user } = await api('POST', '/auth/login', { identifier: identifier.value, authKey });
      await finish(await vault.unwrapKey(kek, wrappedKey), user, done);
    }, button('Quên mật khẩu?', null, () => forgotScreen(status, done, identifier.value), 'btn-link w-100')),
    separator(),
    h('div', { class: 'gate-stack' },
      status.google && googleButton('Đăng nhập bằng Google'),
      status.signup && button('Tạo tài khoản mới', 'person-plus', () => registerScreen(status, done), 'btn-outline-primary btn-lg w-100')),
    homeButton(status)));
}

function registerScreen(status, done, draft = {}) {
  const displayName = h('input', { class: 'form-control', autocomplete: 'name', maxlength: 80, autofocus: true, value: draft.displayName || '' });
  const username = h('input', { class: 'form-control', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', maxlength: 30, value: draft.username || '' });
  const email = h('input', { class: 'form-control', type: 'email', autocomplete: 'email', maxlength: 200, value: draft.email || '' });
  const fields = newPasswordFields('Mật khẩu');
  const understood = h('input', { type: 'checkbox', class: 'form-check-input', id: 'understood' });
  const back = () => loginScreen(status, done);
  screen('Tạo tài khoản', 'Mỗi tài khoản có danh sách ứng dụng và kho mật khẩu riêng, người khác không xem được.', h('div', {},
    status.google && [googleButton('Đăng ký bằng Google'), separator()],
    gateForm([
      field('Họ và tên', displayName),
      field('Tên đăng nhập', username, 'Chữ không dấu, số, dấu chấm hoặc gạch. Ví dụ: nguyen.van.a'),
      field('Email (không bắt buộc)', email, 'Có thể dùng thay tên đăng nhập.'),
      fields.nodes,
      h('div', { class: 'form-check notice' }, understood, h('label', { class: 'form-check-label', for: 'understood' },
        'Tôi hiểu: nếu quên mật khẩu và mất cả mã khôi phục thì không ai mở lại được các mật khẩu đã lưu.')),
    ], 'Tiếp tục', async () => {
      const profile = { displayName: displayName.value, username: username.value, email: email.value };
      if (!profile.displayName.trim()) throw new Error('Vui lòng nhập họ và tên.');
      const password = fields.read();
      if (!understood.checked) throw new Error('Vui lòng đánh dấu vào ô xác nhận phía trên.');
      await api('POST', '/auth/available', profile);
      const rawKey = vault.newVaultKey();
      const code = vault.newRecoveryCode();
      const body = { ...profile, ...await passwordPackage(password, rawKey), ...await recoveryPackage(code, rawKey) };
      recoveryScreen(code, async () => {
        const { user } = await api('POST', '/auth/register', body);
        await finish(rawKey, user, done);
      }, () => registerScreen(status, done, profile));
    }, button('Đã có tài khoản? Đăng nhập', null, back, 'btn-link w-100')),
    homeButton(status)));
}

function recoveryScreen(code, save, back) {
  const saved = h('input', { type: 'checkbox', class: 'form-check-input', id: 'saved' });
  screen('Cất giữ mã khôi phục', 'Mã này giúp bạn đặt lại mật khẩu khi quên. Nó chỉ hiện một lần. Hãy in ra hoặc chép lại, không chụp gửi cho người khác.', gateForm([
    recoveryCodeView(code),
    h('div', { class: 'form-check notice' }, saved, h('label', { class: 'form-check-label', for: 'saved' }, 'Tôi đã cất mã khôi phục ở nơi an toàn.')),
  ], 'Hoàn tất', async () => {
    if (!saved.checked) throw new Error('Vui lòng cất mã khôi phục rồi đánh dấu vào ô xác nhận.');
    await save();
  }, button('Quay lại', null, back, 'btn-link w-100')));
}

function forgotScreen(status, done, known) {
  const identifier = h('input', { class: 'form-control', autocomplete: 'username', autocapitalize: 'none', spellcheck: 'false', value: known || '' });
  const code = h('input', { class: 'form-control code-input', autocomplete: 'off', spellcheck: 'false', placeholder: 'XXXX-XXXX-…' });
  (known ? code : identifier).setAttribute('autofocus', '');
  screen('Quên mật khẩu', 'Nhập mã khôi phục 32 ký tự đã cất giữ khi tạo tài khoản. Không có mã này thì các mật khẩu đã lưu không thể mở lại.', gateForm(
    [field('Tên đăng nhập hoặc email', identifier), field('Mã khôi phục', code)], 'Kiểm tra mã', async () => {
      const { kek, authKey } = await vault.fromRecoveryCode(code.value);
      const { recoveryWrappedKey } = await api('POST', '/auth/recover', { identifier: identifier.value, recoveryKey: authKey });
      resetScreen(await vault.unwrapKey(kek, recoveryWrappedKey), done);
    }, button('Quay lại', null, () => loginScreen(status, done), 'btn-link w-100')));
}

function resetScreen(rawKey, done) {
  const fields = newPasswordFields();
  fields.first.setAttribute('autofocus', '');
  screen('Đặt mật khẩu mới', 'Mã khôi phục đúng. Dữ liệu của bạn vẫn còn nguyên.', gateForm(fields.nodes, 'Lưu mật khẩu mới', async () => {
    const next = await passwordPackage(fields.read(), rawKey);
    const { user } = await api('POST', '/auth/reset', { next });
    await finish(rawKey, user, done);
    toast('Đã đặt mật khẩu mới.');
  }));
}

// done: vào trang chủ của tài khoản. guest: vào trang chủ xem trước khi chưa đăng nhập.
export async function showGate(done, guest) {
  if (!window.isSecureContext || !crypto.subtle) {
    screen('Không thể mở an toàn', 'Trình duyệt chỉ cho phép mã hóa trên địa chỉ localhost hoặc https. Hãy mở ứng dụng bằng một trong hai địa chỉ đó.', null);
    return;
  }
  const google = new URLSearchParams(location.search).get('google');
  if (google) history.replaceState(null, '', location.pathname);
  try {
    const status = await api('GET', '/auth/status');
    Object.assign(state, { online: status.online, google: status.google, user: status.user });
    const reason = sessionStorage.getItem('lock-reason');
    sessionStorage.removeItem('lock-reason');
    if (status.user) {
      localStorage.setItem(LAST_USER, status.user.username);
      await done(); // Phiên còn hạn: vào thẳng trang chủ, kho mật khẩu sẽ hỏi mật khẩu khi cần.
      if (google === 'linked') toast('Đã liên kết tài khoản Google.');
      else if (google) toast(GOOGLE_MESSAGES[google] || GOOGLE_MESSAGES.failed, 'error');
      return;
    }
    status.home = () => guest(status.apps, {
      login: () => loginScreen(status, done),
      register: status.signup && (() => registerScreen(status, done)),
    });
    const message = reason || GOOGLE_MESSAGES[google];
    if (message) loginScreen(status, done, message);
    else await status.home();
  } catch (err) {
    screen('Chưa kết nối được', err.message, button('Thử lại', 'arrow-clockwise', () => showGate(done, guest), 'btn-primary btn-lg w-100'));
  }
}
