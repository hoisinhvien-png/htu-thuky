// Màn hình 3 và 4: biểu mẫu website và chi tiết tài khoản.
import { api } from './api.js';
import { copy } from './clipboard.js';
import * as vault from './crypto.js';
import { newPasswordFields, passwordPackage, recoveryCodeView, recoveryPackage } from './login.js';
import { state } from './state.js';
import { button, field, h, icon, modal, passwordInput, run, toast } from './ui.js';

const ICONS = ['globe2', 'openai', 'robot', 'google', 'envelope-fill', 'cloud-fill', 'book-fill', 'briefcase-fill', 'person-badge-fill',
  'bank2', 'mortarboard-fill', 'people-fill', 'folder-fill', 'file-earmark-text-fill', 'calendar-event-fill', 'chat-dots-fill',
  'facebook', 'youtube', 'telephone-fill', 'camera-video-fill', 'cart-fill', 'credit-card-fill', 'heart-pulse-fill', 'newspaper'];
const COLORS = [['#0f5c6e', 'Xanh cổ vịt'], ['#2563c9', 'Xanh dương'], ['#0b7a5f', 'Xanh lá'], ['#8a5a00', 'Nâu vàng'], ['#c5372c', 'Đỏ'], ['#7b2d43', 'Đỏ mận'], ['#6741b8', 'Tím'], ['#4a5560', 'Xám']];

const context = (id) => `credential:${id}`;
export const seal = (key, id, data) => vault.encryptJson(key, data, context(id));
export const unseal = (key, id, envelope) => vault.decryptJson(key, envelope, context(id));

export function siteIcon(site, preview) {
  const tile = h('span', { class: 'site-icon', 'aria-hidden': 'true' });
  if (preview || site.icon.startsWith('up:')) {
    tile.classList.add('photo');
    tile.append(h('img', { src: preview || `/api/websites/icons/${site.icon.slice(3)}`, alt: '', draggable: 'false' }));
  } else {
    tile.style.backgroundColor = site.color;
    tile.append(site.icon ? icon(site.icon.slice(3)) : (site.name.trim()[0] || '?').toUpperCase());
  }
  return tile;
}

// Hỏi mật khẩu và mở kho. Máy chủ kiểm tra để áp dụng giới hạn số lần sai.
// Trả về { kek, authKey, rawKey }, hoặc null nếu người dùng đóng hộp thoại.
export async function askPassword(reason) {
  let result = null;
  const password = passwordInput({ autofocus: true, autocomplete: 'current-password' });
  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = h('button', { type: 'submit', class: 'btn btn-primary', form: 'ask-password' }, 'Xác nhận');
  const form = h('form', {
    id: 'ask-password',
    onsubmit: (event) => {
      event.preventDefault();
      error.textContent = '';
      run(submit, async () => {
        const { kdf, wrappedKey } = await api('GET', '/auth/keys');
        const keys = await vault.fromPassword(password.input.value, kdf);
        await api('POST', '/auth/verify', { authKey: keys.authKey });
        const rawKey = await vault.unwrapKey(keys.kek, wrappedKey);
        state.key ??= await vault.importVaultKey(rawKey);
        result = { ...keys, rawKey };
        box.hide();
      }, (text) => { error.textContent = text; });
    },
  }, h('p', {}, reason), field('Mật khẩu', password.group), error);
  const box = modal('Nhập mật khẩu', form, [submit]);
  await box.closed;
  return result;
}

// Tài khoản đăng ký bằng Google chưa có mật khẩu, nên cần tạo một mật khẩu để khóa kho.
async function createVault() {
  const fields = newPasswordFields('Mật khẩu kho');
  const error = h('div', { class: 'gate-error', role: 'alert' });
  let created = false;
  const submit = button('Tạo kho', null, () => run(submit, async () => {
    const rawKey = vault.newVaultKey();
    const code = vault.newRecoveryCode();
    await api('POST', '/auth/vault', { ...await passwordPackage(fields.read(), rawKey), ...await recoveryPackage(code, rawKey) });
    state.key = await vault.importVaultKey(rawKey);
    state.user.hasVault = true;
    created = true;
    box.hide();
    await box.closed;
    await modal('Cất giữ mã khôi phục', h('div', {}, h('p', {}, 'Mã này giúp bạn đặt lại mật khẩu kho khi quên. Nó chỉ hiện một lần, hãy in ra hoặc chép lại ngay.'), recoveryCodeView(code))).closed;
    finished();
  }, (text) => { error.textContent = text; }), 'btn-primary');
  let finished;
  const done = new Promise((resolve) => { finished = resolve; });
  const box = modal('Tạo mật khẩu kho', h('div', {},
    h('p', {}, 'Các mật khẩu website được khóa bằng một mật khẩu riêng mà cả Google lẫn máy chủ đều không biết. Quên mật khẩu này và mất mã khôi phục thì không mở lại được.'),
    fields.nodes, error), [submit]);
  await box.closed;
  if (created) await done;
  return created;
}

// Bảo đảm kho đang mở. Trả về false nếu người dùng không muốn tiếp tục.
export async function ensureVault() {
  if (state.key) return true;
  if (!state.user.hasVault) return createVault();
  return Boolean(await askPassword('Kho mật khẩu đang khóa. Nhập mật khẩu tài khoản để mở.'));
}

// Vừa mở kho xong thì không hỏi lại lần nữa.
async function confirmAccess() {
  if (!state.key) return ensureVault();
  return !state.settings.askPassword || Boolean(await askPassword('Cần xác nhận trước khi xem thông tin tài khoản.'));
}

async function loadCredential(site) {
  const { credential } = await api('GET', `/websites/${site.id}/credential`);
  return credential ? unseal(state.key, site.id, credential) : null;
}

export async function openDetails(site, edit) {
  let confirmed = false;
  if (site.hasCredential && !state.key) {
    if (!await ensureVault()) return;
    confirmed = true;
  }
  const secret = site.hasCredential ? await loadCredential(site) : null;
  const guard = async () => { confirmed ||= await confirmAccess(); return confirmed; };
  let hideTimer;

  const row = (label, value, actions) => h('div', { class: 'detail-row' }, h('div', { class: 'detail-label' }, label), value, h('div', { class: 'button-row' }, actions));
  const copyButton = (label, text, isSecret) => button(label, 'copy', (e) => run(e.currentTarget, async () => {
    if (isSecret && !await guard()) return;
    await copy(text, isSecret, state.settings.clipboardSeconds);
    toast(isSecret ? `Đã sao chép mật khẩu. Sẽ tự xóa sau ${state.settings.clipboardSeconds} giây.` : 'Đã sao chép tên đăng nhập.');
  }), 'btn-primary');

  const body = h('div', { class: 'details' },
    h('div', { class: 'detail-head' }, siteIcon(site), h('div', {}, h('strong', {}, site.name),
      site.url ? h('a', { href: site.url, target: '_blank', rel: 'noopener noreferrer' }, site.url) : h('span', { class: 'text-secondary' }, 'Chưa có địa chỉ website'))));

  if (!secret) {
    body.append(h('p', { class: 'empty-note' }, 'Chưa lưu tài khoản cho website này.'));
  } else {
    if (secret.username) body.append(row('Tên đăng nhập', h('div', { class: 'detail-value' }, secret.username), copyButton('Sao chép tên đăng nhập', secret.username, false)));
    if (secret.password) {
      const value = h('div', { class: 'detail-value secret', translate: 'no' }, '••••••••••');
      const setShown = (shown) => {
        clearTimeout(hideTimer);
        value.textContent = shown ? secret.password : '••••••••••';
        toggle.replaceChildren(icon(shown ? 'eye-slash' : 'eye'), h('span', {}, shown ? 'Ẩn' : 'Hiện'));
        toggle.dataset.shown = shown ? '1' : '';
        if (shown) hideTimer = setTimeout(() => setShown(false), 30_000);
      };
      const toggle = button('Hiện', 'eye', () => run(null, async () => {
        if (toggle.dataset.shown) setShown(false);
        else if (await guard()) setShown(true);
      }));
      body.append(row('Mật khẩu', value, [copyButton('Sao chép mật khẩu', secret.password, true), toggle]));
    }
    if (secret.note) body.append(h('div', { class: 'detail-row' }, h('div', { class: 'detail-label' }, 'Ghi chú'), h('div', { class: 'detail-value note' }, secret.note)));
  }
  const box = modal('Thông tin tài khoản', body, [
    button(secret ? 'Chỉnh sửa' : 'Thêm tài khoản', 'pencil', async () => { box.hide(); await box.closed; edit(site); }, 'btn-outline-secondary'),
    site.url && h('a', { class: 'btn btn-outline-primary', href: site.url, target: '_blank', rel: 'noopener noreferrer' }, icon('box-arrow-up-right'), h('span', {}, 'Mở trang')),
  ].filter(Boolean), { onclose: () => clearTimeout(hideTimer) });
}

// Thu nhỏ và vẽ lại ảnh ngay trong trình duyệt: ảnh nhẹ hơn và loại bỏ dữ liệu ẩn đi kèm.
async function shrinkImage(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode().catch(() => { throw new Error('Không đọc được ảnh này. Hãy chọn ảnh PNG, JPG hoặc WebP.'); });
    const size = 160;
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const [w, ht] = [img.naturalWidth * scale, img.naturalHeight * scale];
    const canvas = h('canvas', { width: size, height: size });
    canvas.getContext('2d').drawImage(img, (size - w) / 2, (size - ht) / 2, w, ht);
    return canvas.toDataURL('image/png');
  } finally {
    URL.revokeObjectURL(url);
  }
}

function normalizeUrl(text) {
  const value = text.trim();
  if (!value) throw new Error('Vui lòng nhập địa chỉ website.');
  const full = /^[a-z][a-z0-9+.-]*:/i.test(value) && !/^[^/]+:\d+/.test(value) ? value : `https://${value}`;
  if (!URL.canParse(full) || !/^https?:$/.test(new URL(full).protocol)) throw new Error('Địa chỉ website không hợp lệ. Ví dụ: https://mail.google.com');
  return full;
}

export async function openForm(site, done) {
  const editing = Boolean(site);
  if (editing && site.hasCredential && !await confirmAccess()) return;
  const secret = editing && site.hasCredential ? await loadCredential(site) : null;
  const draft = editing ? { ...site } : { id: crypto.randomUUID(), name: '', url: '', description: '', groupId: null, icon: 'bi:globe2', color: COLORS[0][0] };
  let photo = null;

  const name = h('input', { class: 'form-control', maxlength: 100, value: draft.name, autofocus: true, oninput: () => paint() });
  const url = h('input', { class: 'form-control', type: 'url', inputmode: 'url', maxlength: 2000, value: draft.url, placeholder: 'https://…' });
  const description = h('input', { class: 'form-control', maxlength: 300, value: draft.description });
  const group = h('select', { class: 'form-select' }, h('option', { value: '' }, 'Chưa phân nhóm'), state.groups.map((g) => h('option', { value: g.id }, g.name)));
  group.value = draft.groupId || '';
  const username = h('input', { class: 'form-control', maxlength: 500, autocomplete: 'off', spellcheck: 'false', value: secret?.username || '' });
  const password = passwordInput({ maxlength: 1000, autocomplete: 'new-password', value: secret?.password || '' });
  const note = h('textarea', { class: 'form-control', rows: 3, maxlength: 3000, value: secret?.note || '' });

  const preview = h('div', { class: 'icon-preview' });
  const choices = h('div', { class: 'icon-choices', role: 'group', 'aria-label': 'Biểu tượng có sẵn' });
  const colors = h('div', { class: 'color-choices', role: 'group', 'aria-label': 'Màu nền biểu tượng' });
  const pick = (value) => { draft.icon = value; photo = null; paint(); };
  for (const id of ['', ...ICONS]) {
    choices.append(h('button', { type: 'button', 'data-icon': id ? `bi:${id}` : '', 'aria-label': id ? `Biểu tượng ${id.replace(/-fill|2$/g, '')}` : 'Chữ cái đầu của tên', onclick: () => pick(id ? `bi:${id}` : '') }, id ? icon(id) : 'Aa'));
  }
  for (const [code, label] of COLORS) {
    const swatch = h('button', { type: 'button', 'data-color': code, 'aria-label': `Màu ${label}`, title: label, onclick: () => { draft.color = code; paint(); } });
    swatch.style.backgroundColor = code;
    colors.append(swatch);
  }
  const file = h('input', { type: 'file', accept: 'image/png,image/jpeg,image/webp', class: 'visually-hidden', onchange: () => run(null, async () => {
    if (!file.files[0]) return;
    photo = await shrinkImage(file.files[0]);
    paint();
  }) });
  function paint() {
    preview.replaceChildren(siteIcon({ ...draft, name: name.value }, photo));
    const isPhoto = photo || draft.icon.startsWith('up:');
    for (const b of choices.children) b.setAttribute('aria-pressed', String(!isPhoto && b.dataset.icon === draft.icon));
    for (const b of colors.children) b.setAttribute('aria-pressed', String(b.dataset.color === draft.color));
    colors.hidden = Boolean(isPhoto);
  }
  paint();

  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = h('button', { type: 'submit', form: 'site-form', class: 'btn btn-primary' }, icon('check-lg'), h('span', {}, 'Lưu'));
  const form = h('form', {
    id: 'site-form',
    novalidate: true,
    onsubmit: (event) => {
      event.preventDefault();
      error.textContent = '';
      run(submit, async () => {
        if (!name.value.trim()) throw new Error('Vui lòng nhập tên nền tảng.');
        const body = { id: draft.id, name: name.value, url: normalizeUrl(url.value), description: description.value, groupId: group.value || null, icon: draft.icon, color: draft.color };
        const data = { username: username.value.trim(), password: password.input.value, note: note.value.trim() };
        const hasData = Object.values(data).some(Boolean);
        if (hasData && !await ensureVault()) return;
        body.credential = hasData ? await seal(state.key, draft.id, data) : null;
        if (photo) body.icon = `up:${(await api('POST', '/websites/icons', { data: photo.split(',')[1] })).id}`;
        await (editing ? api('PUT', `/websites/${draft.id}`, body) : api('POST', '/websites', body));
        await done();
        box.hide();
        toast(editing ? 'Đã lưu thay đổi.' : 'Đã thêm website.');
      }, (text) => { error.textContent = text; error.scrollIntoView({ block: 'nearest' }); });
    },
  },
  h('fieldset', {}, h('legend', {}, 'Website'), field('Tên nền tảng', name), field('Địa chỉ website', url),
    h('div', { class: 'two-columns' }, field('Nhóm', group), field('Mô tả ngắn (không bắt buộc)', description))),
  h('fieldset', {}, h('legend', {}, 'Hình đại diện'),
    h('div', { class: 'icon-editor' }, preview, h('div', {}, choices, colors,
      button('Tải ảnh lên', 'upload', () => file.click(), 'btn-outline-primary mt-2'), file))),
  h('fieldset', {}, h('legend', {}, 'Tài khoản'),
    h('p', { class: 'form-text mt-0' }, icon('shield-lock-fill'), ' Phần này được mã hóa trên máy của bạn trước khi lưu.'),
    field('Tên đăng nhập', username), field('Mật khẩu', password.group), field('Ghi chú', note)),
  error);
  const box = modal(editing ? 'Chỉnh sửa website' : 'Thêm website', form, [
    button('Hủy', null, () => box.hide(), 'btn-outline-secondary'), submit], { size: 'modal-lg' });
}
