// Các hộp thoại của thư ký: thêm và sửa việc, phản hồi việc được giao, báo cáo Excel, email nhắc việc.
import { ApiError, api } from './api.js';
import { button, confirmBox, field, h, modal, run, toast } from './ui.js';

export const STATUS = { todo: 'Chưa làm', doing: 'Đang làm', done: 'Đã xong' };

export const showDate = (day) => (day ? day.split('-').reverse().join('/') : '');
export const shift = (day, n) => new Date(Date.parse(day) + n * 86_400_000).toISOString().slice(0, 10);

export function select(options, value, props = {}) {
  const el = h('select', { class: 'form-select', ...props }, Object.entries(options).map(([v, label]) => h('option', { value: v }, label)));
  el.value = String(value);
  return el;
}

const errorLine = () => h('div', { class: 'gate-error', role: 'alert' });

export function peopleList(people) {
  return h('datalist', { id: 'secretary-people' }, people.map((p) => h('option', { value: p.name })));
}

// Nhập tên quen thì tự điền tài khoản đã dùng lần trước.
export const accountFor = (people, name) => people.find((p) => p.name.toLowerCase() === name.trim().toLowerCase())?.account ?? '';

export function openTask(task, { people, today, done }) {
  const title = h('textarea', { class: 'form-control', rows: 2, maxlength: 300, value: task?.title ?? '', autofocus: true });
  const status = select(STATUS, task?.status ?? 'todo', { onchange: () => paint() });
  const dueDate = h('input', { type: 'date', class: 'form-control', value: task?.dueDate ?? '' });
  const dueTime = h('input', { type: 'time', class: 'form-control', value: task?.dueTime ?? '' });
  const doneDate = h('input', { type: 'date', class: 'form-control', max: today, value: task?.doneDate ?? today });
  const remind = select({ 0: 'Đúng ngày hết hạn', 1: 'Trước 1 ngày', 2: 'Trước 2 ngày', 3: 'Trước 3 ngày', 7: 'Trước 1 tuần', 14: 'Trước 2 tuần', 30: 'Trước 30 ngày' }, task?.remindDays ?? 1);
  const high = h('input', { type: 'checkbox', class: 'form-check-input', id: 'secretary-high', checked: task?.priority === 'high' });
  const account = h('input', { class: 'form-control', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', value: task?.assigneeAccount ?? '' });
  const assignee = h('input', { class: 'form-control', list: 'secretary-people', maxlength: 100, autocomplete: 'off', value: task?.assigneeName ?? '',
    onchange: () => { account.value = accountFor(people, assignee.value) || (assignee.value.trim() ? account.value : ''); } });
  const note = h('textarea', { class: 'form-control', rows: 3, maxlength: 4000, value: task?.note ?? '' });
  const doneField = field('Ngày làm xong', doneDate);
  const paint = () => { doneField.hidden = status.value !== 'done'; };
  paint();
  const error = errorLine();

  const save = button('Lưu', null, () => run(save, async () => {
    const body = {
      title: title.value.replace(/\s+/g, ' '), status: status.value, dueDate: dueDate.value || null, dueTime: dueTime.value || null,
      doneDate: status.value === 'done' ? doneDate.value || today : null, remindDays: Number(remind.value), priority: high.checked ? 'high' : 'normal',
      assigneeName: assignee.value, assigneeAccount: account.value, note: note.value,
    };
    if (task) await api('PUT', `/secretary/tasks/${task.id}`, body);
    else await api('POST', '/secretary/tasks', { items: [body] });
    box.hide();
    toast(task ? 'Đã lưu thay đổi.' : 'Đã thêm việc.');
    await done();
  }, (text) => { error.textContent = text; }), 'btn-primary');
  const remove = task && button('Xóa việc', null, async () => {
    if (!await confirmBox('Xóa việc này?', `“${task.title}” sẽ bị xóa vĩnh viễn.`, 'Xóa')) return;
    await run(remove, async () => {
      await api('DELETE', `/secretary/tasks/${task.id}`);
      box.hide();
      toast('Đã xóa việc.');
      await done();
    });
  }, 'btn-outline-danger me-auto');

  const box = modal(task ? 'Sửa việc' : 'Thêm việc', h('div', {},
    field('Nội dung việc', title),
    h('div', { class: 'two-columns' }, field('Trạng thái', status), doneField),
    h('div', { class: 'two-columns' }, field('Hạn', dueDate), field('Giờ', dueTime)),
    h('div', { class: 'two-columns' }, field('Nhắc', remind),
      h('div', { class: 'form-check secretary-check' }, high, h('label', { class: 'form-check-label', for: 'secretary-high' }, 'Việc ưu tiên'))),
    h('fieldset', {}, h('legend', {}, 'Giao cho người khác'),
      h('div', { class: 'two-columns' }, field('Tên người làm', assignee, 'Để trống nếu bạn tự làm.'),
        field('Tên đăng nhập của họ', account, 'Nếu họ có tài khoản ở đây, việc sẽ hiện trong thư ký của họ.'))),
    field('Ghi chú', note),
    task?.source && h('p', { class: 'form-text' }, `Câu gốc: “${task.source}”`), error), [remove, save].filter(Boolean));
}

// Người được giao chỉ cập nhật tiến độ và phản hồi, không sửa nội dung việc.
export function openReceived(task, { done }) {
  const status = select(STATUS, task.status);
  const reply = h('textarea', { class: 'form-control', rows: 3, maxlength: 1000, value: task.reply });
  const error = errorLine();
  const save = button('Lưu', null, () => run(save, async () => {
    if (status.value !== task.status) await api('PUT', `/secretary/tasks/${task.id}/status`, { status: status.value });
    await api('PUT', `/secretary/tasks/${task.id}/response`, { state: 'accepted', reply: reply.value });
    box.hide();
    toast(`Đã báo lại cho ${task.ownerName}.`);
    await done();
  }, (text) => { error.textContent = text; }), 'btn-primary');
  const box = modal('Việc được giao', h('div', {},
    h('p', { class: 'secretary-lead' }, task.title),
    h('p', { class: 'form-text' }, `${task.ownerName} giao${task.dueDate ? `, hạn ${showDate(task.dueDate)}${task.dueTime ? ` ${task.dueTime}` : ''}` : ''}.`),
    task.note && h('p', { class: 'secretary-note' }, task.note),
    field('Tiến độ', status), field(`Phản hồi cho ${task.ownerName}`, reply), error), [save]);
}

export function openReport(today) {
  const [y, m] = today.split('-').map(Number);
  const month = (offset) => [new Date(Date.UTC(y, m - 1 + offset, 1)), new Date(Date.UTC(y, m + offset, 0))].map((d) => d.toISOString().slice(0, 10));
  const monday = shift(today, 1 - (new Date(today).getUTCDay() || 7));
  const ranges = [['Tuần này', monday, shift(monday, 6)], ['Tuần trước', shift(monday, -7), shift(monday, -1)],
    ['Tháng này', ...month(0)], ['Tháng trước', ...month(-1)], ['Cả năm', `${y}-01-01`, `${y}-12-31`]];
  const from = h('input', { type: 'date', class: 'form-control', oninput: () => paint() });
  const to = h('input', { type: 'date', class: 'form-control', oninput: () => paint() });
  const chips = ranges.map(([label, a, b]) => h('button', { type: 'button', class: 'filter', onclick: () => { from.value = a; to.value = b; paint(); } }, label));
  const paint = () => chips.forEach((chip, i) => chip.setAttribute('aria-pressed', String(from.value === ranges[i][1] && to.value === ranges[i][2])));
  [, from.value, to.value] = ranges[2];
  paint();
  const error = errorLine();
  const submit = button('Tải tệp Excel', 'file-earmark-arrow-down', () => run(submit, async () => {
    error.textContent = '';
    const res = await fetch(`/api/secretary/report?from=${encodeURIComponent(from.value)}&to=${encodeURIComponent(to.value)}`)
      .catch(() => { throw new ApiError(0, { error: 'Không kết nối được máy chủ.' }); });
    if (res.status === 401) window.dispatchEvent(new Event('session-expired'));
    if (!res.ok) throw new ApiError(res.status, await res.json().catch(() => ({})));
    const url = URL.createObjectURL(await res.blob());
    h('a', { href: url, download: `bao-cao-cong-viec-${from.value}-${to.value}.xlsx` }).click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
    box.hide();
    toast('Đã tạo báo cáo Excel.');
  }, (text) => { error.textContent = text; }), 'btn-primary');
  const box = modal('Báo cáo Excel', h('div', {},
    h('div', { class: 'filters field', role: 'group', 'aria-label': 'Chọn nhanh khoảng ngày' }, chips),
    h('div', { class: 'two-columns' }, field('Từ ngày', from), field('Đến ngày', to)),
    h('p', { class: 'form-text' }, 'Tệp gồm việc đã xong trong khoảng ngày này, mọi việc chưa xong và việc đã giao cho người khác.'), error), [submit]);
}

export async function openMail() {
  let status = await api('GET', '/secretary/mail');
  const body = h('div', {});
  const error = errorLine();
  const show = (text) => { error.textContent = text; };
  const paint = (step) => {
    error.textContent = '';
    if (!status.available) {
      body.replaceChildren(h('p', { class: 'mb-0' }, 'Thư ký nhắc ngay trên màn hình này mỗi khi bạn mở. Nhắc qua email chưa bật trên máy chủ.'));
    } else if (status.verified) {
      const stop = button('Tắt email', null, () => run(stop, async () => { await api('DELETE', '/secretary/mail'); status = await api('GET', '/secretary/mail'); paint(); toast('Đã tắt email nhắc việc.'); }, show), 'btn-outline-danger');
      body.replaceChildren(h('p', {}, `Mỗi sáng khoảng 7 giờ, thư nhắc được gửi tới ${status.email} nếu có việc quá hạn hoặc sắp đến hạn.`), stop, error);
    } else if (step === 'code') {
      const code = h('input', { class: 'form-control', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: 6 });
      const confirm = button('Xác nhận', null, () => run(confirm, async () => { await api('POST', '/secretary/mail/confirm', { code: code.value }); status = await api('GET', '/secretary/mail'); paint(); toast('Đã bật email nhắc việc.'); }, show), 'btn-primary');
      body.replaceChildren(field(`Mã 6 số vừa gửi tới ${status.email}`, code, 'Không thấy thư thì kiểm tra mục Thư rác.'), error, h('div', { class: 'button-row' }, confirm, button('Đổi địa chỉ', null, () => paint(), 'btn-outline-secondary')));
      code.focus();
    } else {
      const email = h('input', { type: 'email', class: 'form-control', autocomplete: 'email', value: status.email });
      const send = button('Gửi mã xác nhận', null, () => run(send, async () => { await api('POST', '/secretary/mail', { email: email.value }); status = await api('GET', '/secretary/mail'); paint('code'); }, show), 'btn-primary');
      body.replaceChildren(h('p', {}, 'Nhận một email mỗi sáng khi có việc quá hạn hoặc sắp đến hạn.'), field('Email nhận thư nhắc', email), error, send);
    }
  };
  paint();
  modal('Nhắc việc', body);
}
