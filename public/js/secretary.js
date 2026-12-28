// Thư ký công việc: kể bằng lời, xem lại, lưu, theo dõi, giao việc và nhắc hạn.
import { api } from './api.js';
import { STATUS, accountFor, openMail, openReceived, openReport, openTask, peopleList, select, shift, showDate } from './secretary-forms.js';
import { state } from './state.js';
import { listen, voiceSupported } from './secretary-voice.js';
import { button, h, icon, run, toast } from './ui.js';

const EXAMPLE = 'Hôm nay đã họp giao ban và gửi báo cáo tháng. Giao cho Lan soạn kế hoạch Tết, hạn thứ 6. Sáng mai 8h họp với phòng Đào tạo.';
const VIEWS = [
  ['open', 'Cần làm', (t) => t.status !== 'done' && (!t.mine || !t.assigneeName)],
  ['received', 'Được giao', (t) => !t.mine && t.status !== 'done'],
  ['given', 'Đã giao', (t) => t.mine && t.assigneeName && t.status !== 'done'],
  ['done', 'Đã xong', (t) => t.status === 'done'],
];

let data = { tasks: [], people: [], today: '', since: null };
let view = 'open';
let all = false;
let parts;

const draftKey = () => `secretary-draft-${state.user?.id ?? ''}`;

async function reload() {
  data = await api('GET', `/secretary/tasks${all ? '?all=1' : ''}`);
  paint();
  window.dispatchEvent(new Event('secretary-changed')); // Để thanh trên cùng cập nhật con số nhắc.
}

const context = () => ({ people: data.people, today: data.today, done: reload });

// --- Kể việc và xem lại trước khi lưu ---
function compose() {
  let spoken = false; // Lời nói không có dấu câu nên cần tách theo cách riêng.
  const text = h('textarea', { class: 'form-control', rows: 3, maxlength: 5000, id: 'secretary-text', placeholder: EXAMPLE, value: sessionStorage.getItem(draftKey()) ?? '',
    oninput: () => { if (!text.value.trim()) spoken = false; sessionStorage.setItem(draftKey(), text.value); },
    onkeydown: (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) submit.click(); } });
  const submit = button('Tách thành việc', 'list-check', () => run(submit, async () => {
    const { items } = await api('POST', '/secretary/parse', { text: text.value, spoken });
    if (!items.length) { toast('Chưa thấy việc nào trong đoạn này. Hãy thử viết rõ hơn.', 'error'); return; }
    review(items, () => { text.value = ''; spoken = false; sessionStorage.removeItem(draftKey()); });
  }), 'btn-primary');
  let session = null;
  const paintMic = (on) => {
    mic.replaceChildren(icon(on ? 'stop-fill' : 'mic-fill'), h('span', {}, on ? 'Xong, tách việc' : 'Nói'));
    mic.classList.toggle('listening', on);
    text.readOnly = on;
    submit.disabled = on;
    live.textContent = on ? 'Đang nghe, bạn cứ nói…' : '';
  };
  const speak = () => {
    if (session) { session.stop(); return; }
    const before = text.value.trim();
    const join = (said) => [before, said].filter(Boolean).join(before && !/[.!?\n]$/.test(before) ? '. ' : ' ').slice(0, 5000);
    try {
      session = listen({
        alive: () => mic.isConnected,
        ontext: (said, partial) => {
          text.value = join([said, partial].filter(Boolean).join(', '));
          text.scrollTop = text.scrollHeight;
          sessionStorage.setItem(draftKey(), text.value);
        },
        onend: (said, failure) => {
          session = null;
          paintMic(false);
          text.value = join(said);
          sessionStorage.setItem(draftKey(), text.value);
          if (failure) toast(failure, 'error');
          else if (!said) toast('Chưa nghe thấy gì. Hãy nói gần micro hơn rồi thử lại.', 'error');
          if (said) { spoken = true; submit.click(); }
        },
      });
      paintMic(true);
    } catch { toast('Không mở được micro. Hãy thử lại, hoặc gõ chữ.', 'error'); }
  };
  const mic = button('', null, speak, 'btn-accent secretary-mic');
  const live = h('p', { class: 'secretary-live', role: 'status' });
  if (voiceSupported) paintMic(false);
  return h('section', { class: 'secretary-compose' },
    h('label', { for: 'secretary-text', class: 'secretary-ask' }, 'Bạn đã làm gì, sắp làm gì?'),
    text,
    h('div', { class: 'secretary-compose-foot' },
      h('p', { class: 'form-text' }, voiceSupported ? 'Bấm Nói rồi kể việc, hoặc gõ chữ. Bạn được xem lại trước khi lưu.' : 'Viết như đang nói. Bạn được xem lại từng việc trước khi lưu. Muốn nói thay vì gõ, hãy mở trang bằng Chrome.'),
      h('div', { class: 'button-row' }, voiceSupported && mic, submit)),
    live,
    voiceSupported && h('p', { class: 'form-text secretary-voice-note' }, 'Khi bạn bấm Nói, trình duyệt có thể gửi giọng nói tới máy chủ của hãng (Chrome là Google) để đổi thành chữ. Đừng đọc mật khẩu hay thông tin mật.'));
}

function reviewRow(item, onremove) {
  const title = h('input', { class: 'form-control', maxlength: 300, value: item.title, 'aria-label': 'Nội dung việc', oninput: () => { item.title = title.value; } });
  const status = select(STATUS, item.status, { 'aria-label': 'Trạng thái', onchange: () => { item.status = status.value; paintDate(); } });
  const date = h('input', { type: 'date', class: 'form-control', onchange: () => { item[item.status === 'done' ? 'doneDate' : 'dueDate'] = date.value || null; } });
  const time = h('input', { type: 'time', class: 'form-control', 'aria-label': 'Giờ', value: item.dueTime ?? '', onchange: () => { item.dueTime = time.value || null; } });
  const dateLabel = h('span', {});
  const paintDate = () => {
    const done = item.status === 'done';
    if (done) item.doneDate ??= data.today;
    dateLabel.textContent = done ? 'Xong ngày' : 'Hạn';
    date.value = (done ? item.doneDate : item.dueDate) ?? '';
    time.hidden = done;
  };
  paintDate();
  const account = h('span', { class: 'secretary-account' });
  const paintAccount = () => { account.textContent = item.assigneeAccount ? `@${item.assigneeAccount}` : ''; };
  const who = h('input', { class: 'form-control', list: 'secretary-people', maxlength: 100, autocomplete: 'off', value: item.assigneeName, placeholder: 'Tôi tự làm',
    oninput: () => { item.assigneeName = who.value; item.assigneeAccount = accountFor(data.people, who.value); paintAccount(); } });
  paintAccount();
  return h('li', { class: 'secretary-review-row' },
    h('div', { class: 'secretary-review-title' }, title,
      button('', 'x-lg', onremove, 'btn-outline-secondary', { 'aria-label': `Bỏ việc: ${item.title}` })),
    h('div', { class: 'secretary-review-fields' },
      status, h('label', {}, dateLabel, date), time,
      h('label', {}, h('span', {}, 'Người làm'), who, account)));
}

function review(items, onsaved) {
  const list = h('ul', { class: 'secretary-review-list' });
  const save = button('', 'check-lg', () => run(save, async () => {
    const { added } = await api('POST', '/secretary/tasks', { items });
    onsaved();
    parts.review.replaceChildren();
    toast(`Đã lưu ${added} việc.`);
    await reload();
  }), 'btn-primary');
  const paintRows = () => {
    if (!items.length) { parts.review.replaceChildren(); return; }
    list.replaceChildren(...items.map((item) => reviewRow(item, () => { items.splice(items.indexOf(item), 1); paintRows(); })));
    save.lastChild.textContent = `Lưu ${items.length} việc`;
  };
  parts.review.replaceChildren(h('section', { class: 'secretary-review' },
    h('h2', { tabindex: '-1' }, 'Xem lại rồi lưu'), list,
    h('div', { class: 'button-row' }, save, button('Bỏ, viết lại', null, () => { parts.review.replaceChildren(); document.getElementById('secretary-text').focus(); }, 'btn-outline-secondary'))));
  save.append(h('span', {}));
  paintRows();
  parts.review.querySelector('h2').focus();
}

// --- Danh sách việc ---
function dueText(task) {
  if (task.status === 'done') return `Xong ${showDate(task.doneDate)}`;
  if (!task.dueDate) return '';
  const days = Math.round((Date.parse(task.dueDate) - Date.parse(data.today)) / 86_400_000);
  const near = { '-1': 'hôm qua', 0: 'hôm nay', 1: 'ngày mai' }[days];
  return `${days < 0 ? 'Quá hạn' : 'Hạn'} ${near ?? showDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ''}`;
}

function assignText(task) {
  if (!task.mine) return `${task.ownerName} giao`;
  if (!task.assigneeName) return '';
  const answer = { pending: ' (chờ nhận)', accepted: ' (đã nhận)', declined: ' (đã từ chối)' }[task.assignState] ?? '';
  return `Giao ${task.assigneeName}${answer}`;
}

function row(task) {
  const done = task.status === 'done';
  const pending = !task.mine && task.assignState === 'pending' && !done;
  const toggle = h('button', { type: 'button', class: 'secretary-tick', role: 'checkbox', 'aria-checked': String(done), 'aria-label': `Đã xong: ${task.title}`,
    onclick: () => run(toggle, async () => {
      await api('PUT', `/secretary/tasks/${task.id}/status`, { status: done ? 'todo' : 'done' });
      toast(done ? 'Đã chuyển lại thành chưa làm.' : 'Đã xong một việc.');
      await reload();
    }) }, done && icon('check-lg'));
  const answer = (value) => (e) => run(e.currentTarget, async () => {
    await api('PUT', `/secretary/tasks/${task.id}/response`, { state: value });
    toast(value === 'accepted' ? 'Đã nhận việc.' : 'Đã từ chối việc.');
    await reload();
  });
  const due = dueText(task);
  const who = assignText(task);
  return h('li', { class: `secretary-task ${task.alert}${done ? ' done' : ''}` }, toggle,
    h('div', { class: 'secretary-body' },
      h('div', { class: 'secretary-title' }, task.title),
      h('div', { class: 'secretary-meta' },
        task.priority === 'high' && h('span', { class: 'secretary-high' }, 'Ưu tiên'),
        task.status === 'doing' && h('span', {}, 'Đang làm'),
        due && h('span', { class: 'secretary-due' }, due),
        who && h('span', {}, who)),
      task.note && h('p', { class: 'secretary-note' }, task.note),
      task.reply && h('p', { class: 'secretary-note' }, `${task.mine ? task.assigneeName : 'Bạn'} phản hồi: ${task.reply}`)),
    h('div', { class: 'secretary-row-actions' }, pending
      ? [button('Nhận việc', null, answer('accepted'), 'btn-primary'), button('Từ chối', null, answer('declined'), 'btn-outline-secondary')]
      : button(task.mine ? 'Sửa' : 'Báo lại', null, () => (task.mine ? openTask : openReceived)(task, context()), 'btn-outline-primary', { 'aria-label': `${task.mine ? 'Sửa' : 'Báo lại'}: ${task.title}` })));
}

function groups(tasks) {
  if (view === 'done') {
    const days = new Map();
    for (const t of [...tasks].sort((a, b) => b.doneDate.localeCompare(a.doneDate))) days.set(t.doneDate, [...(days.get(t.doneDate) ?? []), t]);
    return [...days].map(([day, list]) => [day === data.today ? 'Hôm nay' : showDate(day), list]);
  }
  const week = shift(data.today, 7);
  const sorted = [...tasks].sort((a, b) => `${a.dueDate ?? '9999'}${a.dueTime ?? '99'}`.localeCompare(`${b.dueDate ?? '9999'}${b.dueTime ?? '99'}`));
  return [
    ['Quá hạn', (t) => t.dueDate && t.dueDate < data.today],
    ['Hôm nay', (t) => t.dueDate === data.today],
    ['7 ngày tới', (t) => t.dueDate > data.today && t.dueDate <= week],
    ['Sau đó', (t) => t.dueDate > week],
    ['Chưa có hạn', (t) => !t.dueDate],
  ].map(([label, test]) => [label, sorted.filter(test)]).filter(([, list]) => list.length);
}

function paintAlerts() {
  const count = (kind) => data.tasks.filter((t) => t.alert === kind).length;
  const waiting = data.tasks.filter((t) => !t.mine && t.assignState === 'pending' && t.status !== 'done').length;
  const lines = [[count('overdue'), 'việc đã quá hạn'], [count('today'), 'việc hết hạn hôm nay'], [count('soon'), 'việc sắp đến hạn'], [waiting, 'việc mới được giao, chờ bạn nhận']]
    .filter(([n]) => n).map(([n, label]) => `${n} ${label}`);
  parts.alerts.hidden = !lines.length;
  parts.alerts.className = `secretary-alerts${count('overdue') ? ' late' : ''}`;
  parts.alerts.replaceChildren(icon('bell-fill'), h('span', {}, `Nhắc bạn: ${lines.join(', ')}.`));
}

function paint() {
  paintAlerts();
  parts.people.replaceChildren(peopleList(data.people));
  parts.filters.replaceChildren(...VIEWS.map(([id, label, test]) => h('button', {
    type: 'button', class: 'filter', 'aria-pressed': String(id === view), onclick: () => { view = id; paint(); },
  }, id === 'done' ? label : `${label} (${data.tasks.filter(test).length})`)));
  const list = data.tasks.filter(VIEWS.find(([id]) => id === view)[2]);
  const empty = { open: 'Không còn việc nào cần làm.', received: 'Chưa có ai giao việc cho bạn.', given: 'Bạn chưa giao việc cho ai.', done: 'Chưa có việc nào xong.' }[view];
  parts.list.replaceChildren(
    ...(list.length ? groups(list).map(([label, tasks]) => h('section', {}, h('h2', { class: 'secretary-group' }, label), h('ul', { class: 'secretary-list' }, tasks.map(row)))) : [h('p', { class: 'empty' }, empty)]),
    ...(view === 'done' && data.since ? [button('Xem cả việc xong trước đó', null, (e) => run(e.currentTarget, async () => { all = true; await reload(); }))] : []));
}

export async function mountSecretary(container) {
  view = 'open';
  all = false;
  parts = { review: h('div', {}), alerts: h('div', { class: 'secretary-alerts', role: 'status', hidden: true }), filters: h('div', { class: 'filters', role: 'group', 'aria-label': 'Lọc công việc' }), people: h('div', {}), list: h('div', {}) };
  const own = parts;
  container.replaceChildren(h('div', { class: 'secretary' }, parts.alerts, compose(), parts.review,
    h('div', { class: 'toolbar secretary-toolbar' }, parts.filters, h('div', { class: 'button-row' },
      button('Thêm việc', 'plus-lg', () => openTask(null, context())),
      button('Báo cáo Excel', 'file-earmark-spreadsheet', () => openReport(data.today)),
      button('Nhắc việc', 'bell', () => run(null, openMail)))),
    parts.list, parts.people,
    h('p', { class: 'form-text' }, 'Nội dung công việc được lưu trên máy chủ để nhắc hạn và giao việc, không mã hóa như kho mật khẩu. Đừng ghi mật khẩu vào đây.')));
  // Quay lại trang thì cập nhật, vì người khác có thể vừa giao việc.
  const refresh = () => {
    if (parts !== own || !container.isConnected) { window.removeEventListener('focus', refresh); return; }
    if (!document.querySelector('.modal')) reload().catch(() => {});
  };
  window.addEventListener('focus', refresh);
  await run(null, reload);
}
