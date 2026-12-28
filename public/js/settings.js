// Màn hình cài đặt: giao diện, bảo mật, nhóm, sao lưu và khôi phục.
import { askPassword, ensureVault, seal, unseal } from './account.js';
import { api } from './api.js';
import * as vault from './crypto.js';
import { newPasswordFields, passwordPackage, recoveryCodeView, recoveryPackage } from './login.js';
import { state } from './state.js';
import { button, confirmBox, dateStamp, download, field, h, icon, modal, passwordInput, run, toast } from './ui.js';

const FORMAT = 'pdp-backup';
const LIST_FORMAT = 'pdp-shortcuts';

function select(name, options, refresh) {
  const el = h('select', { class: 'form-select', onchange: () => run(el, async () => {
    const value = typeof options[0][0] === 'number' ? Number(el.value) : el.value;
    state.settings = await api('PUT', '/settings', { [name]: value });
    refresh();
    toast('Đã lưu cài đặt.');
  }) }, options.map(([value, label]) => h('option', { value }, label)));
  el.value = String(state.settings[name]);
  return el;
}

function appearance(refresh) {
  return h('div', {},
    field('Giao diện', select('theme', [['light', 'Sáng'], ['dark', 'Tối'], ['auto', 'Theo thiết bị']], refresh)),
    field('Kích thước biểu tượng', select('iconSize', [['small', 'Nhỏ'], ['medium', 'Vừa'], ['large', 'Lớn']], refresh)),
    field('Cách hiển thị', select('view', [['grid', 'Dạng ô lưới'], ['list', 'Dạng danh sách']], refresh)));
}

function account() {
  const displayName = h('input', { class: 'form-control', maxlength: 80, value: state.user.displayName });
  const email = h('input', { class: 'form-control', type: 'email', maxlength: 200, value: state.user.email || '' });
  const save = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Lưu thông tin');
  const google = h('div', { class: 'button-row' });
  const paint = () => google.replaceChildren(state.user.hasGoogle
    ? button('Gỡ liên kết Google', 'google', (e) => run(e.currentTarget, async () => {
      state.user = (await api('DELETE', '/auth/google')).user;
      paint();
      toast('Đã gỡ liên kết Google.');
    }))
    : h('a', { class: 'btn btn-outline-primary', href: '/api/auth/google?link=1' }, icon('google'), h('span', {}, 'Liên kết tài khoản Google')));
  paint();
  return h('div', {},
    h('p', {}, 'Tên đăng nhập: ', h('strong', {}, state.user.username)),
    h('form', { onsubmit: (e) => {
      e.preventDefault();
      run(save, async () => {
        state.user = (await api('PUT', '/auth/profile', { displayName: displayName.value, email: email.value })).user;
        toast('Đã lưu thông tin tài khoản.');
      });
    } }, field('Họ và tên', displayName), field('Email', email, 'Có thể dùng email này thay tên đăng nhập.'), save),
    (state.google || state.user.hasGoogle) && [h('hr'), google]);
}

function security(refresh) {
  const ask = h('input', { type: 'checkbox', class: 'form-check-input', id: 'ask-pass', role: 'switch', checked: state.settings.askPassword, onchange: () => run(ask, async () => {
    state.settings = await api('PUT', '/settings', { askPassword: ask.checked });
    toast('Đã lưu cài đặt.');
  }) });
  return h('div', {},
    field('Tự động khóa khi không sử dụng', select('autoLockMinutes', [1, 3, 5, 7, 10, 15, 30].map((n) => [n, `${n} phút`]), refresh), 'Nên để từ 5 đến 10 phút.'),
    field('Tự xóa mật khẩu đã sao chép', select('clipboardSeconds', [15, 30, 60, 120].map((n) => [n, `Sau ${n} giây`]), refresh), 'Nếu bạn đang ở trang khác, việc xóa diễn ra khi quay lại ứng dụng. Lịch sử clipboard của Windows (phím Windows + V) không tự xóa theo.'),
    h('div', { class: 'form-check form-switch field' }, ask, h('label', { class: 'form-check-label', for: 'ask-pass' }, 'Hỏi lại mật khẩu trước khi xem, sao chép hoặc sửa mật khẩu')),
    h('hr'),
    state.user.hasVault
      ? h('div', { class: 'button-row' },
        button('Đổi mật khẩu', 'key', changePassword),
        button('Tạo mã khôi phục mới', 'life-preserver', renewRecovery))
      : button('Tạo mật khẩu kho', 'key', () => run(null, async () => { if (await ensureVault()) toast('Đã tạo mật khẩu kho.'); })));
}

async function changePassword() {
  const current = await askPassword('Nhập mật khẩu hiện tại để tiếp tục.');
  if (!current) return;
  const fields = newPasswordFields();
  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = button('Lưu mật khẩu mới', null, () => run(submit, async () => {
    const next = await passwordPackage(fields.read(), current.rawKey);
    await api('POST', '/auth/password', { authKey: current.authKey, next });
    box.hide();
    toast('Đã đổi mật khẩu. Các thiết bị khác đã bị đăng xuất.');
  }, (text) => { error.textContent = text; }), 'btn-primary');
  const box = modal('Đổi mật khẩu', h('div', {}, fields.nodes, error,
    h('p', { class: 'form-text' }, 'Các tệp sao lưu cũ vẫn mở bằng mật khẩu tại thời điểm sao lưu.')), [submit]);
}

async function renewRecovery() {
  const current = await askPassword('Mã khôi phục cũ sẽ hết hiệu lực. Nhập mật khẩu để tiếp tục.');
  if (!current) return;
  await run(null, async () => {
    const code = vault.newRecoveryCode();
    await api('POST', '/auth/recovery', { authKey: current.authKey, ...await recoveryPackage(code, current.rawKey) });
    modal('Mã khôi phục mới', h('div', {}, h('p', {}, 'Mã này chỉ hiện một lần. Hãy cất giữ ngay và hủy mã cũ.'), recoveryCodeView(code)));
  });
}

function groups(reload) {
  const list = h('ul', { class: 'group-list' });
  const update = async (job) => { await job(); await reload(); paint(); };
  function paint() {
    list.replaceChildren(...state.groups.map((g, i) => {
      const input = h('input', { class: 'form-control', value: g.name, maxlength: 50, 'aria-label': `Tên nhóm ${g.name}`, onchange: () => run(input, () => update(async () => {
        await api('PUT', `/settings/groups/${g.id}`, { name: input.value });
        toast('Đã đổi tên nhóm.');
      })) });
      const move = (to) => update(() => {
        const ids = state.groups.map((x) => x.id);
        [ids[i], ids[to]] = [ids[to], ids[i]];
        return api('PUT', '/settings/groups/order', { ids });
      });
      return h('li', {}, input,
        button('', 'arrow-up', (e) => run(e.currentTarget, () => move(i - 1)), 'btn-outline-secondary', { disabled: i === 0, 'aria-label': `Đưa nhóm ${g.name} lên` }),
        button('', 'arrow-down', (e) => run(e.currentTarget, () => move(i + 1)), 'btn-outline-secondary', { disabled: i === state.groups.length - 1, 'aria-label': `Đưa nhóm ${g.name} xuống` }),
        button('', 'trash', async () => {
          if (await confirmBox('Xóa nhóm?', `Nhóm “${g.name}” sẽ bị xóa. Các website trong nhóm vẫn được giữ lại.`, 'Xóa nhóm')) await run(null, () => update(() => api('DELETE', `/settings/groups/${g.id}`)));
        }, 'btn-outline-danger', { 'aria-label': `Xóa nhóm ${g.name}` }));
    }));
  }
  const name = h('input', { class: 'form-control', maxlength: 50, placeholder: 'Tên nhóm mới', 'aria-label': 'Tên nhóm mới' });
  const add = h('button', { type: 'submit', class: 'btn btn-primary' }, 'Thêm nhóm');
  paint();
  return h('div', {}, list, h('form', { class: 'input-group', onsubmit: (e) => {
    e.preventDefault();
    run(add, () => update(async () => { await api('POST', '/settings/groups', { name: name.value }); name.value = ''; }));
  } }, name, add));
}

async function makeBackup() {
  if (!await ensureVault()) return undefined;
  const { keys, data } = await api('GET', '/settings/backup');
  const file = { format: FORMAT, version: 1, createdAt: new Date().toISOString(), keys, payload: await vault.encryptJson(state.key, data, 'backup:1') };
  const { savedAs } = await api('POST', '/settings/backup', state.online ? {} : file);
  download(`sao-luu-${dateStamp()}.json`, JSON.stringify(file));
  return savedAs;
}

async function readFile(input) {
  const file = input.files[0];
  input.value = '';
  try {
    return JSON.parse(await file.text());
  } catch {
    throw new Error('Không đọc được tệp này. Hãy chọn đúng tệp .json do ứng dụng tạo ra.');
  }
}

function openRestore(file, reload) {
  if (file?.format !== FORMAT || file.version !== 1 || !file.keys || !file.payload) throw new Error('Đây không phải tệp sao lưu của ứng dụng.');
  const secret = passwordInput({ autofocus: true });
  const error = h('div', { class: 'gate-error', role: 'alert' });
  const submit = button('Khôi phục', 'arrow-counterclockwise', () => run(submit, async () => {
    error.textContent = '';
    const text = secret.input.value;
    let oldKey;
    try {
      const isCode = text.replace(/[^0-9a-z]/gi, '').length === 32 && /^[0-9a-z\s-]+$/i.test(text);
      const attempts = [async () => vault.unwrapKey((await vault.fromPassword(text, file.keys.kdf)).kek, file.keys.wrappedKey)];
      if (isCode) attempts.unshift(async () => vault.unwrapKey((await vault.fromRecoveryCode(text)).kek, file.keys.recoveryWrappedKey));
      oldKey = await vault.importVaultKey(await Promise.any(attempts.map((f) => f())));
    } catch {
      throw new Error('Mật khẩu hoặc mã khôi phục không khớp với tệp sao lưu này.');
    }
    const data = await vault.decryptJson(oldKey, file.payload, 'backup:1').catch(() => { throw new Error('Tệp sao lưu bị hỏng hoặc đã bị sửa.'); });
    // Giữ lại một bản của dữ liệu hiện tại trước khi thay thế.
    if (await makeBackup() === undefined) return;
    // Cấp mã định danh mới (tệp có thể đến từ tài khoản khác) và mã hóa lại bằng khóa hiện tại.
    const groupIds = new Map(data.groups.map((g) => [g.id, crypto.randomUUID()]));
    data.groups = data.groups.map((g) => ({ ...g, id: groupIds.get(g.id) }));
    for (const site of data.sites) {
      const id = crypto.randomUUID();
      if (site.credential) site.credential = await seal(state.key, id, await unseal(oldKey, site.id, site.credential));
      Object.assign(site, { id, groupId: groupIds.get(site.groupId) ?? null });
    }
    await api('POST', '/settings/restore', data);
    await reload();
    box.hide();
    toast(`Đã khôi phục ${data.sites.length} website.`);
  }, (text) => { error.textContent = text; }), 'btn-danger');
  const when = new Date(file.createdAt);
  const box = modal('Khôi phục dữ liệu', h('div', {},
    h('p', {}, `Bản sao lưu ngày ${when.toLocaleString('vi-VN')}. Toàn bộ website và tài khoản hiện tại sẽ được thay bằng dữ liệu trong tệp. Ứng dụng tự tải về một bản sao lưu của dữ liệu hiện tại trước khi thay.`),
    field('Mật khẩu hoặc mã khôi phục của bản sao lưu', secret.group), error), [submit]);
}

function data(reload) {
  const picker = (onpick) => {
    const input = h('input', { type: 'file', accept: '.json,application/json', class: 'visually-hidden', tabindex: '-1', onchange: () => input.files[0] && run(null, async () => onpick(await readFile(input))) });
    return input;
  };
  const restoreFile = picker((file) => openRestore(file, reload));
  const importFile = picker(async (file) => {
    if (file?.format !== LIST_FORMAT || !Array.isArray(file.items)) throw new Error('Đây không phải tệp danh sách shortcut.');
    const { added, skipped } = await api('POST', '/websites/import', { items: file.items });
    await reload();
    toast(`Đã thêm ${added} website${skipped ? `, bỏ qua ${skipped} mục đã có` : ''}.`);
  });
  const block = (title, text, ...buttons) => h('section', { class: 'data-block' }, h('h3', {}, title), h('p', {}, text), h('div', { class: 'button-row' }, buttons));
  return h('div', {},
    block('Sao lưu toàn bộ', 'Tệp sao lưu gồm website, tài khoản và cài đặt, được mã hóa hoàn toàn. Mở lại bằng mật khẩu hoặc mã khôi phục hiện tại.',
      button('Sao lưu ngay', 'shield-check', (e) => run(e.currentTarget, async () => {
        const savedAs = await makeBackup();
        if (savedAs === undefined) return;
        toast(savedAs ? 'Đã tải tệp sao lưu về và lưu thêm một bản trong thư mục backups.' : 'Đã tải tệp sao lưu về máy.');
      }), 'btn-primary'),
      button('Khôi phục từ tệp', 'arrow-counterclockwise', () => restoreFile.click()), restoreFile),
    block('Danh sách shortcut', 'Chỉ gồm tên, địa chỉ, mô tả và nhóm. Không kèm tài khoản hay mật khẩu nên có thể chia sẻ cho người khác.',
      button('Xuất danh sách', 'box-arrow-up', () => {
        const names = new Map(state.groups.map((g) => [g.id, g.name]));
        const items = state.sites.map((s) => ({ name: s.name, url: s.url, description: s.description, group: names.get(s.groupId) || '', icon: s.icon.startsWith('bi:') ? s.icon : '', color: s.color }));
        download(`danh-sach-shortcut-${dateStamp()}.json`, JSON.stringify({ format: LIST_FORMAT, version: 1, items }, null, 2));
      }),
      button('Nhập danh sách', 'box-arrow-in-down', () => importFile.click()), importFile));
}

export function openSettings(refresh, reload) {
  const tabs = [
    ['Tài khoản', 'person-circle', account],
    ['Giao diện', 'palette', () => appearance(refresh)],
    ['Bảo mật', 'shield-lock', () => security(refresh)],
    ['Nhóm', 'collection', () => groups(reload)],
    ['Sao lưu', 'archive', () => data(reload)],
  ];
  const panel = h('div', { class: 'settings-panel', role: 'tabpanel' });
  const show = (i) => {
    bar.querySelectorAll('button').forEach((b, n) => b.setAttribute('aria-selected', String(n === i)));
    panel.replaceChildren(tabs[i][2]());
  };
  const bar = h('div', { class: 'settings-tabs', role: 'tablist' }, tabs.map(([label, name], i) =>
    h('button', { type: 'button', role: 'tab', onclick: () => show(i) }, icon(name), h('span', {}, label))));
  modal('Cài đặt', h('div', {}, bar, panel), [], { size: 'modal-lg' });
  show(0);
}
