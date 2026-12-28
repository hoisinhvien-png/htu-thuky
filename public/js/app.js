// Màn hình 2: trang chủ, tìm kiếm, sắp xếp và tự động khóa.
import { openDetails, openForm, siteIcon } from './account.js';
import { api } from './api.js';
import { clearNow, watchClipboard } from './clipboard.js';
import { showGate } from './login.js';
import { mountSecretary } from './secretary.js';
import { openSettings } from './settings.js';
import { plain, state } from './state.js';
import { brand, button, confirmBox, h, icon, modal, run, toast } from './ui.js';

let query = '';
let activeGroup = 'all';
let arranging = false;
let sortable;
let grid;
let filters;
let askSignIn = null; // Chỉ có khi chưa đăng nhập: mọi thao tác đều gọi hàm này.

async function reload() {
  Object.assign(state, await api('GET', '/websites'));
  state.settings = await api('GET', '/settings');
  if (!state.groups.some((g) => g.id === activeGroup)) activeGroup = 'all';
  refresh();
}

function refresh() {
  window.applyTheme(state.settings.theme);
  if (!grid) return;
  paintFilters();
  paintGrid();
}

function visibleSites() {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return state.sites.filter((s) => (activeGroup === 'all' || s.groupId === activeGroup)
    && words.every((w) => plain(`${s.name} ${s.description} ${s.url}`).includes(w)));
}

function paintFilters() {
  const count = (id) => state.sites.filter((s) => s.groupId === id).length;
  const items = [{ id: 'all', name: 'Tất cả' }, ...state.groups.filter((g) => count(g.id))];
  filters.replaceChildren(...items.map((g) => h('button', {
    type: 'button', class: 'filter', 'aria-pressed': String(g.id === activeGroup),
    onclick: () => { activeGroup = g.id; paintFilters(); paintGrid(); },
  }, g.name)));
}

const edit = (site) => run(null, () => openForm(site, reload));

// Đặt các mục đang hiện theo thứ tự mới, giữ nguyên chỗ của những mục đang bị lọc.
async function saveOrder(visibleIds) {
  const shown = new Set(visibleIds);
  const byId = new Map(state.sites.map((s) => [s.id, s]));
  const next = [...visibleIds];
  state.sites = state.sites.map((s) => (shown.has(s.id) ? byId.get(next.shift()) : s));
  await api('PUT', '/websites/order', { ids: state.sites.map((s) => s.id) });
}

function card(site, index, all) {
  if (askSignIn) {
    const ask = { type: 'button', onclick: () => askSignIn(`mở ${site.name}`) };
    return h('li', { class: 'site' },
      h('button', { class: 'site-head', tabindex: '-1', ...ask }, siteIcon(site), h('span', { class: 'site-text' },
        h('span', { class: 'site-name' }, site.name), h('span', { class: 'site-description' }, site.description))),
      h('div', { class: 'site-actions' }, h('button', { class: 'btn btn-outline-primary', 'aria-label': `Mở trang ${site.name}`, ...ask }, 'Mở trang')));
  }
  const open = site.url
    ? { href: site.url, target: '_blank', rel: 'noopener noreferrer' }
    : { href: '#', onclick: (e) => { e.preventDefault(); edit(site); } };
  const head = [siteIcon(site), h('span', { class: 'site-text' }, h('span', { class: 'site-name' }, site.name),
    (site.description || !site.url) && h('span', { class: 'site-description' }, site.url ? site.description : 'Chưa có địa chỉ. Bấm để bổ sung.'))];

  let actions;
  if (arranging) {
    const move = (to) => run(null, async () => {
      const ids = all.map((s) => s.id);
      [ids[index], ids[to]] = [ids[to], ids[index]];
      await saveOrder(ids);
      paintGrid();
      grid.querySelector(`[data-id="${site.id}"] .move`)?.focus();
    });
    actions = [
      button('', 'arrow-left', () => move(index - 1), 'btn-outline-secondary move', { disabled: index === 0, 'aria-label': `Đưa ${site.name} về trước` }),
      button('', 'arrow-right', () => move(index + 1), 'btn-outline-secondary move', { disabled: index === all.length - 1, 'aria-label': `Đưa ${site.name} về sau` }),
      button('Sửa', null, () => edit(site), 'btn-outline-primary', { 'aria-label': `Sửa ${site.name}` }),
      button('Xóa', null, async () => {
        if (!await confirmBox('Xóa website?', `“${site.name}” và tài khoản đã lưu kèm theo sẽ bị xóa vĩnh viễn.`, 'Xóa')) return;
        await run(null, async () => { await api('DELETE', `/websites/${site.id}`); await reload(); toast('Đã xóa website.'); });
      }, 'btn-outline-danger', { 'aria-label': `Xóa ${site.name}` }),
    ];
  } else {
    actions = [
      h('a', { class: 'btn btn-primary', ...open, 'aria-label': site.url ? `Mở trang ${site.name}` : `Bổ sung địa chỉ ${site.name}` }, site.url ? 'Mở trang' : 'Bổ sung'),
      button('Tài khoản', null, () => run(null, () => openDetails(site, edit)), 'btn-outline-primary', { 'aria-label': `Tài khoản ${site.name}` }),
    ];
  }
  return h('li', { class: 'site', 'data-id': site.id },
    arranging ? h('div', { class: 'site-head' }, head) : h('a', { class: 'site-head', tabindex: '-1', ...open }, head),
    h('div', { class: 'site-actions' }, actions));
}

function paintGrid() {
  const sites = visibleSites();
  sortable?.destroy();
  sortable = null;
  grid.className = `sites ${state.settings.view} icons-${state.settings.iconSize}${arranging ? ' arranging' : ''}`;
  if (!sites.length) {
    grid.replaceChildren(h('li', { class: 'empty' }, query ? `Không tìm thấy website nào khớp với “${query}”.` : 'Chưa có website nào. Bấm “Thêm website” để bắt đầu.'));
    return;
  }
  grid.replaceChildren(...sites.map(card));
  if (arranging) {
    sortable = window.Sortable.create(grid, {
      animation: 150, handle: '.site-head', delay: 120, delayOnTouchOnly: true,
      onEnd: () => run(null, async () => { await saveOrder([...grid.children].map((el) => el.dataset.id)); paintGrid(); }),
    });
  }
}

async function paintBadge(navigation) {
  const { count } = await api('GET', '/secretary/badge').catch(() => ({ count: 0 }));
  const target = navigation.querySelector('[data-view="secretary"]');
  target.querySelector('.badge-count')?.remove();
  if (count) target.append(h('span', { class: 'badge-count', 'aria-label': `${count} việc cần chú ý` }, String(count)));
}

// Trang chủ khi chưa đăng nhập: xem được danh sách, còn mở, thêm, sửa hay dùng Thư ký thì phải có tài khoản.
async function showGuestHome(apps, { login, register }) {
  Object.assign(state, apps, { settings: { theme: localStorage.getItem('theme') || 'light', view: 'grid', iconSize: 'medium' } });
  askSignIn = async (action) => {
    let next;
    const choose = (screen) => () => { next = screen; box.hide(); };
    const box = modal(register ? 'Bạn cần có tài khoản' : 'Bạn cần đăng nhập',
      h('p', { class: 'mb-0' }, register ? `Hãy đăng ký để ${action}. Nếu đã có tài khoản, bạn chỉ cần đăng nhập.` : `Hãy đăng nhập để ${action}.`), [
        button('Đăng nhập', null, choose(login), register ? 'btn-outline-primary' : 'btn-primary'),
        register && button('Đăng ký', 'person-plus', choose(register), 'btn-primary'),
      ].filter(Boolean));
    await box.closed;
    next?.();
  };
  const search = h('input', { type: 'search', class: 'form-control', placeholder: 'Tìm ứng dụng…', 'aria-label': 'Tìm ứng dụng theo tên', oninput: () => { query = search.value; paintGrid(); } });
  query = '';
  activeGroup = 'all';
  filters = h('div', { class: 'filters', role: 'group', 'aria-label': 'Lọc theo nhóm' });
  grid = h('ul', { class: 'sites' });
  document.getElementById('app').replaceChildren(
    h('header', { class: 'topbar' }, h('div', { class: 'topbar-inner' }, brand('brand'),
      h('div', { class: 'search' }, icon('search'), search),
      h('div', { class: 'topbar-actions' },
        register && button('Đăng ký', 'person-plus', register, 'btn-accent'),
        button('Đăng nhập', 'box-arrow-in-right', login, 'btn-top')))),
    h('nav', { class: 'views', 'aria-label': 'Chuyển mục' },
      h('button', { type: 'button', 'aria-current': 'page' }, icon('grid-fill'), h('span', {}, 'Ứng dụng')),
      h('button', { type: 'button', onclick: () => askSignIn('dùng Thư ký ghi việc, giao việc và nhắc hạn') }, icon('journal-check'), h('span', {}, 'Thư ký'))),
    h('main', { class: 'home' },
      h('p', { class: 'guest-intro' }, register
        ? 'Đăng ký tài khoản để mở các ứng dụng thường dùng, thêm ứng dụng của riêng bạn và nhờ Thư ký theo dõi công việc.'
        : 'Đăng nhập để mở các ứng dụng thường dùng và nhờ Thư ký theo dõi công việc.'),
      h('div', { class: 'toolbar' }, filters, button('Thêm website', 'plus-lg', () => askSignIn('thêm website của riêng bạn'))), grid));
  refresh();
}

async function showHome() {
  askSignIn = null;
  query = '';
  activeGroup = 'all';
  grid = null;
  const search = h('input', { type: 'search', class: 'form-control', placeholder: 'Tìm website…', 'aria-label': 'Tìm website theo tên', oninput: () => { query = search.value; paintGrid(); } });
  const arrange = button('Sửa và sắp xếp', 'pencil-square', () => {
    arranging = !arranging;
    arrange.replaceChildren(icon(arranging ? 'check-lg' : 'pencil-square'), h('span', {}, arranging ? 'Xong' : 'Sửa và sắp xếp'));
    hint.hidden = !arranging;
    paintGrid();
  }, 'btn-outline-primary');
  const hint = h('p', { class: 'arrange-hint', hidden: true }, 'Giữ và kéo biểu tượng để đổi chỗ, hoặc dùng các nút mũi tên.');
  filters = h('div', { class: 'filters', role: 'group', 'aria-label': 'Lọc theo nhóm' });
  grid = h('ul', { class: 'sites' });
  const home = h('main', { class: 'home' }, h('div', { class: 'toolbar' }, filters, arrange), hint, grid);
  const secretary = h('main', { class: 'home', hidden: true });
  // Chỉ hiện thanh chuyển mục khi phần Thư ký đã được cài.
  const navigation = mountSecretary && h('nav', { class: 'views', 'aria-label': 'Chuyển mục' },
    [['apps', 'Ứng dụng', 'grid-fill'], ['secretary', 'Thư ký', 'journal-check']].map(([id, label, name]) =>
      h('button', { type: 'button', 'data-view': id, onclick: () => showView(id) }, icon(name), h('span', {}, label))));
  const showView = (id) => {
    home.hidden = id !== 'apps';
    secretary.hidden = id !== 'secretary';
    navigation?.querySelectorAll('button').forEach((b) => {
      if (b.dataset.view === id) b.setAttribute('aria-current', 'page');
      else b.removeAttribute('aria-current');
    });
    secretary.replaceChildren();
    if (id === 'secretary') run(null, () => mountSecretary(secretary));
    if (navigation) paintBadge(navigation);
  };
  if (navigation) window.addEventListener('secretary-changed', () => paintBadge(navigation));
  search.addEventListener('input', () => { if (home.hidden) showView('apps'); });
  document.getElementById('app').replaceChildren(
    h('header', { class: 'topbar' }, h('div', { class: 'topbar-inner' },
      brand('brand'),
      h('div', { class: 'search' }, icon('search'), search),
      h('div', { class: 'topbar-actions' },
        button('Thêm website', 'plus-lg', () => { showView('apps'); edit(null); }, 'btn-accent'),
        button('Cài đặt', 'gear', () => openSettings(refresh, reload), 'btn-top'),
        button('Đăng xuất', 'box-arrow-right', () => lock(), 'btn-top')))),
    ...[navigation, home, secretary].filter(Boolean));
  await reload();
  showView('apps');
  startAutoLock();
}

// --- Tự động khóa ---
let lastActive = Date.now();
let lastPing = Date.now();
let locking = false;

async function lock(reason) {
  if (locking) return;
  locking = true;
  state.key = null;
  state.user = null;
  document.getElementById('app').replaceChildren();
  document.querySelectorAll('.modal, .modal-backdrop').forEach((el) => el.remove());
  if (reason) sessionStorage.setItem('lock-reason', reason);
  await Promise.race([Promise.allSettled([clearNow(), api('POST', '/auth/logout')]), new Promise((r) => setTimeout(r, 2000))]);
  location.reload(); // Tải lại trang để giải phóng toàn bộ dữ liệu đã giải mã khỏi bộ nhớ.
}

function startAutoLock() {
  lastActive = Date.now();
  const limit = () => state.settings.autoLockMinutes * 60_000;
  const check = () => {
    if (Date.now() - lastActive >= limit()) lock(`Đã tự động đăng xuất sau ${state.settings.autoLockMinutes} phút không sử dụng. Hãy đăng nhập lại.`);
  };
  const active = () => {
    check(); // Máy vừa thức dậy sau khi ngủ: khóa trước, không tính là đang hoạt động.
    if (locking) return;
    lastActive = Date.now();
    if (lastActive - lastPing > 60_000) {
      lastPing = lastActive;
      api('POST', '/auth/ping').catch(() => {});
    }
  };
  for (const type of ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart']) window.addEventListener(type, active, { passive: true });
  document.addEventListener('visibilitychange', check);
  setInterval(check, 3000);
}

window.addEventListener('session-expired', () => { if (state.user) lock('Phiên làm việc đã hết hạn. Vui lòng đăng nhập lại.'); });
window.addEventListener('pageshow', (e) => { if (e.persisted) location.reload(); });
watchClipboard();
showGate(showHome, showGuestHome);
