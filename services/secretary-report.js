// Báo cáo Excel: tổng hợp, việc đã làm, việc đang và sẽ làm, việc giao cho người khác.
import writeExcelFile from 'write-excel-file/node';
import { showDate, today } from './secretary-dates.js';

const STATUS = { todo: 'Chưa làm', doing: 'Đang làm', done: 'Đã xong' };
const ALERT = { overdue: 'Quá hạn', today: 'Hạn hôm nay', soon: 'Sắp đến hạn' };
const ASSIGN = { pending: 'Chờ nhận', accepted: 'Đã nhận', declined: 'Từ chối' };
const FONT = { fontFamily: 'Times New Roman', fontSize: 13 };
const BORDER = { borderColor: '#9aaeb3', borderStyle: 'thin', alignVertical: 'top' };
const HEAD = { ...BORDER, fontWeight: 'bold', backgroundColor: '#0f5c6e', textColor: '#ffffff', align: 'center', alignVertical: 'center', wrap: true, height: 34 };

// Excel lưu ngày không kèm múi giờ, nên dùng nửa đêm UTC để ngày hiện ra đúng.
const dateCell = (day) => (day ? { value: new Date(`${day}T00:00:00Z`), type: Date, format: 'dd/mm/yyyy', align: 'center' } : { value: '' });
const textCell = (value) => ({ value: String(value ?? ''), type: String, format: '@', wrap: true });

function sheet(name, title, columns, tasks, empty) {
  const span = columns.length;
  const merged = (cell) => [{ ...cell, columnSpan: span }, ...Array(span - 1).fill(null)];
  const rows = tasks.map((task, i) => [{ value: i + 1, type: Number, align: 'center', ...BORDER },
    ...columns.slice(1).map(([, , make]) => { const cell = make(task); return { ...(cell?.value === undefined ? textCell(cell) : cell), ...BORDER }; })]);
  return {
    sheet: name,
    orientation: 'landscape',
    stickyRowsCount: 3,
    columns: columns.map(([, width]) => ({ width })),
    data: [
      merged({ value: title, type: String, fontWeight: 'bold', fontSize: 15, align: 'center', height: 28, alignVertical: 'center' }),
      merged({ value: '', type: String }),
      columns.map(([label]) => ({ value: label, type: String, ...HEAD })),
      ...(rows.length ? rows : [merged({ value: empty, type: String, fontStyle: 'italic', align: 'center' })]),
    ],
  };
}

// Khi in, mỗi bảng vừa chiều ngang một trang A4.
const fitWidth = { files: { transform: { 'xl/worksheets/sheet{id}.xml': { transform: (xml) => xml
  .replace(/(<worksheet[^>]*>)(?!<sheetPr)/, '$1<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>')
  .replace(/<pageSetup(?![^>]*fitTo)/, '<pageSetup fitToWidth="1" fitToHeight="0"') } } } };

const STT = ['STT', 6];
const NAME = ['Nội dung công việc', 52, (t) => (t.priority === 'high' ? `${t.title} (ưu tiên)` : t.title)];
const NOTE = ['Ghi chú', 34, (t) => t.note];
const DUE = ['Hạn', 14, (t) => dateCell(t.dueDate)];
const TIME = ['Giờ', 9, (t) => t.dueTime ?? ''];
const WHO = ['Người thực hiện', 24, (t) => (t.mine ? t.assigneeName || 'Tôi' : 'Tôi')];
const FROM = ['Người giao', 22, (t) => (t.mine ? '' : t.ownerName)];

export async function buildReport(tasks, { from, to, person }) {
  const now = today();
  const byDay = (key) => (a, b) => `${a[key] ?? '9999'}${a.dueTime ?? ''}`.localeCompare(`${b[key] ?? '9999'}${b.dueTime ?? ''}`);
  const done = tasks.filter((t) => t.status === 'done' && t.doneDate >= from && t.doneDate <= to).sort(byDay('doneDate'));
  const open = tasks.filter((t) => t.status !== 'done').sort(byDay('dueDate'));
  const given = [...done, ...open].filter((t) => t.mine && t.assigneeName);
  const late = open.filter((t) => t.alert === 'overdue').length;

  const line = (label, value) => [{ value: label, type: String, ...BORDER }, { value, type: Number, align: 'center', ...BORDER }];
  const summary = {
    sheet: 'Tổng hợp',
    columns: [{ width: 46 }, { width: 16 }],
    data: [
      [{ value: 'BÁO CÁO CÔNG VIỆC', type: String, fontWeight: 'bold', fontSize: 16, align: 'center', columnSpan: 2, height: 30 }, null],
      [{ value: `Từ ngày ${showDate(from)} đến ngày ${showDate(to)}`, type: String, align: 'center', columnSpan: 2 }, null],
      [{ value: `Người báo cáo: ${person}`, type: String, columnSpan: 2 }, null],
      [{ value: `Ngày lập: ${showDate(now)}`, type: String, columnSpan: 2 }, null],
      [],
      [{ value: 'Nội dung', type: String, ...HEAD }, { value: 'Số việc', type: String, ...HEAD }],
      line('Việc đã xong trong kỳ', done.length),
      line('Việc đang làm', open.filter((t) => t.status === 'doing').length),
      line('Việc chưa làm', open.filter((t) => t.status === 'todo').length),
      line('Trong đó đã quá hạn', late),
      line('Việc giao cho người khác', given.length),
    ],
  };
  return writeExcelFile([
    summary,
    sheet('Đã làm', `CÔNG VIỆC ĐÃ LÀM (${showDate(from)} - ${showDate(to)})`, [STT, NAME, ['Ngày xong', 14, (t) => dateCell(t.doneDate)], WHO, FROM, NOTE], done, 'Không có việc nào xong trong khoảng ngày này.'),
    sheet('Đang và sẽ làm', 'CÔNG VIỆC ĐANG VÀ SẼ LÀM', [STT, NAME, DUE, TIME, ['Tình trạng', 20, (t) => [STATUS[t.status], ALERT[t.alert]].filter(Boolean).join(', ')], WHO, FROM, NOTE], open, 'Không còn việc nào chưa xong.'),
    sheet('Giao người khác', 'CÔNG VIỆC GIAO CHO NGƯỜI KHÁC', [STT, NAME, ['Người được giao', 24, (t) => t.assigneeName], DUE, ['Tình trạng', 20, (t) => [STATUS[t.status], ALERT[t.alert]].filter(Boolean).join(', ')], ['Nhận việc', 14, (t) => ASSIGN[t.assignState] ?? ''], ['Phản hồi', 30, (t) => t.reply]], given, 'Chưa giao việc cho ai.'),
  ], { ...FONT, dateFormat: 'dd/mm/yyyy', features: [fitWidth] }).toBuffer();
}
