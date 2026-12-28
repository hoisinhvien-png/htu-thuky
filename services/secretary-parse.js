// Tách câu nói tiếng Việt thành các công việc: tên việc, trạng thái, hạn, người được giao.
// Chạy hoàn toàn trên máy chủ của ứng dụng, không gửi nội dung đi đâu. Kết quả luôn được
// đưa cho người dùng xem và sửa trước khi lưu.
import { addDays, endOfMonth, makeDay, today as currentDay, weekday } from './secretary-dates.js';

const strip = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D');
const words = (list) => list.trim().split(/\s*,\s*/).sort((a, b) => b.length - a.length).join('|');

const VERBS = words(`bàn giao, báo cáo, bảo trì, bổ sung, cài đặt, cập nhật, chấm, chấm điểm, chỉnh sửa, chốt, chụp, chuẩn bị, chuyển,
  công bố, dạy, dọn, dự, duyệt, dự họp, đăng, đăng ký, đánh giá, đặt, đề xuất, đi, điều chỉnh, đón, đọc, đôn đốc, ghi, giải quyết, giao, giao ban, gặp, gọi, gọi điện, gửi,
  hoàn chỉnh, hoàn thành, hoàn thiện, họp, học, hỗ trợ, hướng dẫn, in, kê khai, kết nối, khảo sát, khắc phục, kiểm kê, kiểm tra, ký, làm, làm việc, lập, lấy, lên kế hoạch, lên lịch, liên hệ,
  mời, mua, nghiệm thu, nhắc, nhận, nhập, nhờ, nộp, phát, phát hành, phân công, phê duyệt, phỏng vấn, phối hợp, quay, quyết toán, rà soát, sắp xếp, scan, soạn, soạn thảo, sửa, tạo,
  tập huấn, tham dự, tham gia, tham mưu, thanh toán, thẩm định, theo dõi, thiết kế, thông báo, thống kê, thu, thu thập, tiếp, tiếp nhận, tìm, tổ chức, tổng hợp, tổng kết, trả, trả lời, trao đổi,
  triển khai, trình, trình ký, tuyển, tuyên truyền, vận động, vệ sinh, viết, xác nhận, xây dựng, xem, xem lại, xin, xin ý kiến, xử lý, yêu cầu`);
const PEOPLE = 'anh|chị|cô|chú|bác|em|bạn|thầy|ông|bà|đồng chí|đ/c|sếp|ths\\.?|ts\\.?|pgs\\.?';
const UNITS = 'văn phòng|phòng|ban|khoa|tổ|đội|nhóm|trung tâm|bộ môn|chi đoàn|chi hội|chi bộ|đoàn|hội|clb|câu lạc bộ|lớp|viện';
// Tên đơn vị viết thường có chứa động từ ("đào tạo", "tổ chức") nên phải nhận ra trước.
const UNIT_NAMES = words(`đào tạo sau đại học, đào tạo, tổ chức cán bộ, tổ chức hành chính, tổ chức, công tác sinh viên, công tác học sinh sinh viên, chính trị và công tác sinh viên,
  kế hoạch tài chính, kế hoạch, tài chính, tài vụ, hành chính tổng hợp, hành chính quản trị, hành chính, tổng hợp, quản trị, quản lý khoa học, thanh tra, khảo thí, truyền thông, sự kiện, thiết kế, hậu cần`);
const SUBJECT = 'chúng tôi|chúng em|chúng ta|bọn em|tôi|mình|tớ|em|ta';
const ASSIGN = 'giao việc|giao(?! (?:ban|lưu|dịch|thông|hàng|nhận|tiếp))|phân công|nhờ|yêu cầu|bảo';
const FUTURE = 'sẽ|cần phải|cần|phải|sắp|định|dự kiến|dự định|nhớ|hãy';
const LINKS = 'sắp tới|và sau đó|sau đó|rồi thì|rồi|ngoài ra|tiếp theo|tiếp đó|bên cạnh đó|còn lại|còn|nhưng|đồng thời|và|với lại|thì|cuối cùng';
const DEADLINE = 'hạn chót là|hạn chót|thời hạn|hạn cuối|hạn là|hạn đến|hạn|deadline|chậm nhất là|chậm nhất|muộn nhất là|muộn nhất|trước khi hết|trước|đến hết|xong trong|xong trước';
const DATE_PREP = `(?:(?:là|vào|trong|từ|đến|tới|ngay|lúc|xong|buổi|sáng|trưa|chiều|tối)\\s+)*`;
const NUMBERS = { một: 1, hai: 2, ba: 3, bốn: 4, tư: 4, năm: 5, sáu: 6, bảy: 7, bẩy: 7, tám: 8, chín: 9, mười: 10 };
const NUM = `\\d{1,2}|${Object.keys(NUMBERS).join('|')}`;
const WEEKDAY = 'thứ\\s+(?:hai|ba|tư|năm|sáu|bảy|bẩy|[2-7])|t[2-7]|chủ\\s+nhật|cn';
const L = '(?<![\\p{L}\\p{N}])';
const R = '(?![\\p{L}\\p{N}])';

// Mỗi mẫu có hai bản: có dấu và không dấu (dùng khi người dùng gõ không dấu cả đoạn).
const cache = new Map();
function rx(source, bare, flags = 'iu') {
  const key = `${bare}${flags}${source}`;
  if (!cache.has(key)) {
    // Bỏ dấu cả mẫu; các ký hiệu regex đều là ASCII nên không bị ảnh hưởng.
    cache.set(key, new RegExp((bare ? strip(source) : source).replace(/ (?![?*+])/g, '\\s+'), flags));
  }
  return cache.get(key);
}

const number = (text) => Number(text) || Object.entries(NUMBERS).find(([k]) => k === text || strip(k) === strip(text))?.[1];
const PERIOD = 'sáng|trưa|chiều|tối';

// --- Ngày ---
// Mỗi quy tắc trả về ngày, có xét việc đã làm (nhìn về quá khứ) hay sắp làm (nhìn về tương lai).
const DATE_RULES = [
  [`(${PERIOD}|đêm)\\s+(?:hôm )?(nay|qua|mai)`, (m, c) => addDays(c.today, { nay: 0, qua: -1, mai: 1 }[m[2].toLowerCase()])],
  ['(?:ngày )?hôm nay|bữa nay|trong ngày hôm nay|trong hôm nay', (m, c) => c.today],
  ['(?:ngày )?hôm qua|bữa qua', (m, c) => addDays(c.today, -1)],
  ['(?:ngày )?hôm kia|bữa kia', (m, c) => addDays(c.today, -2)],
  ['(?:ngày )?(?:mốt|kia)', (m, c) => addDays(c.today, 2), (m) => /\s/.test(m[0])],
  ['ngày mai|mai', (m, c) => addDays(c.today, 1), (m, c) => {
    if (/\s/.test(m[0])) return true;
    const before = c.text.slice(0, m.index);
    return !rx(`(?:${PEOPLE}) $`, c.bare).test(before) && (m[0] === 'mai' || !/\S/.test(before));
  }],
  [`(${WEEKDAY})(?: (?:của )?(tuần sau|tuần tới|tuần này|tuần trước|tuần rồi|sau|tới|này|trước|vừa rồi|vừa qua|tuần sau nữa))?`, (m, c) => {
    const name = strip(m[1].toLowerCase());
    const tail = name.replace(/^thu\s+|^t(?=\d)/, '');
    const target = /^c/.test(name) ? 7 : (Number(tail) || { hai: 2, ba: 3, tu: 4, nam: 5, sau: 6, bay: 7 }[tail]) - 1;
    const monday = addDays(c.today, 1 - weekday(c.today));
    const mod = strip((m[2] ?? '').toLowerCase()).replace(/\s+/g, ' ');
    if (mod === 'tuan sau nua') return addDays(monday, 14 + target - 1);
    if (['tuan sau', 'tuan toi', 'sau'].includes(mod)) return addDays(monday, 7 + target - 1);
    if (!mod && c.nextWeek) return addDays(monday, 7 + target - 1);
    if (mod === 'tuan nay') return addDays(monday, target - 1);
    if (['tuan truoc', 'tuan roi'].includes(mod)) return addDays(monday, -7 + target - 1);
    const past = ['truoc', 'vua roi', 'vua qua'].includes(mod) || (!mod && c.done);
    const ahead = (target - weekday(c.today) + 7) % 7;
    if (past) return addDays(c.today, ahead === 0 && !mod ? 0 : ahead - 7);
    return addDays(c.today, ahead === 0 && mod === 'toi' ? 7 : ahead);
  }],
  [`(?:trong )?(${NUM}) (ngày|hôm|tuần|tháng) (nữa|tới|sau)|sau (${NUM}) (ngày|tuần|tháng)`, (m, c) => {
    const n = number((m[1] ?? m[4]).toLowerCase());
    const unit = strip((m[2] ?? m[5]).toLowerCase());
    return addDays(c.today, n * { ngay: 1, hom: 1, tuan: 7, thang: 30 }[unit]);
  }],
  [`(${NUM}) (ngày|hôm|tuần) trước`, (m, c) => addDays(c.today, -number(m[1].toLowerCase()) * (strip(m[2].toLowerCase()) === 'tuan' ? 7 : 1))],
  ['(đầu|giữa|cuối) tuần (sau|tới|này)|(cuối) tuần', (m, c) => {
    const monday = addDays(c.today, 1 - weekday(c.today) + (m[2] && strip(m[2].toLowerCase()) !== 'nay' ? 7 : 0));
    return addDays(monday, { dau: 0, giua: 2, cuoi: 4 }[strip((m[1] ?? m[3]).toLowerCase())]);
  }],
  ['tuần (sau|tới)', (m, c) => addDays(c.today, 12 - weekday(c.today))],
  ['(?:trong )?tuần này', (m, c) => (c.done ? null : addDays(c.today, Math.max(0, 5 - weekday(c.today))))],
  ['(đầu|giữa|cuối) tháng(?: (sau|tới|này))?', (m, c) => {
    const plus = m[2] && strip(m[2].toLowerCase()) !== 'nay' ? 1 : 0;
    const end = endOfMonth(c.today, plus);
    return { dau: `${end.slice(0, 8)}05`, giua: `${end.slice(0, 8)}15`, cuoi: end }[strip(m[1].toLowerCase())];
  }],
  ['tháng (?:sau|tới)', (m, c) => endOfMonth(c.today, 1)],
  ['(?:trong )?tháng này', (m, c) => (c.done ? null : endOfMonth(c.today))],
  ['cuối năm(?: nay)?', (m, c) => `${c.today.slice(0, 4)}-12-31`],
  ['(?:ngày |mùng |mồng )?(\\d{1,2})\\s*[/.-]\\s*(\\d{1,2})\\s*[/.-]\\s*(\\d{4}|\\d{2})', (m) => makeDay(m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]), m[2], m[1])],
  ['(?:ngày )?(?:mùng |mồng )?(\\d{1,2})(?:\\s*/\\s*| tháng )(\\d{1,2})(?:(?: năm |\\s*/\\s*)(\\d{4}))?(?![/\\d])', (m, c) => nearYear(m, c),
    (m, c) => !rx('(?:số|quyết định|nghị định|thông tư|công văn|văn bản|phòng)\\s*:?\\s*$', c.bare).test(c.text.slice(0, m.index))],
  ['(?:ngày mùng |ngày mồng |ngày |mùng |mồng )(\\d{1,2})(?!\\s*[/\\d])', (m, c) => {
    const [y, mo] = c.today.split('-').map(Number);
    for (const step of c.done ? [0, -1, -2] : [0, 1, 2]) {
      const base = new Date(Date.UTC(y, mo - 1 + step, 1));
      const day = makeDay(base.getUTCFullYear(), base.getUTCMonth() + 1, m[1]);
      if (day && (c.done ? day <= c.today : day >= c.today)) return day;
    }
    return null;
  }],
];

// Không ghi năm thì chọn năm hợp lý nhất: tháng 12 mà nói "15/1" là tháng 1 năm sau.
function nearYear(m, c) {
  const year = Number(c.today.slice(0, 4));
  if (m[3]) return makeDay(m[3], m[2], m[1]);
  const day = makeDay(year, m[2], m[1]);
  if (!day) return null;
  if (c.done) return day > c.today ? makeDay(year - 1, m[2], m[1]) : day;
  return day < addDays(c.today, -60) ? makeDay(year + 1, m[2], m[1]) : day;
}

function findDates(text, ctx) {
  const found = [];
  let rest = text;
  for (const [source, make, accept] of DATE_RULES) {
    const pattern = rx(`${L}(?:${source})${R}`, ctx.bare, 'giu');
    pattern.lastIndex = 0;
    for (const m of rest.matchAll(pattern)) {
      const c = { ...ctx, text: rest };
      if (accept && !accept(m, c)) continue;
      const day = make(m, c);
      if (day === null && !rx('này', ctx.bare).test(m[0])) continue;
      const lead = rx(`${L}((?:${DEADLINE}) *:? *)?${DATE_PREP}$`, ctx.bare).exec(text.slice(0, m.index));
      const start = lead ? lead.index : m.index;
      const period = rx(`${L}(${PERIOD})${R}`, ctx.bare).exec(`${lead?.[0] ?? ''} ${m[0]}`)?.[1];
      found.push({ start, end: m.index + m[0].length, day, deadline: Boolean(lead?.[1]), period: period && strip(period.toLowerCase()) });
      rest = rest.slice(0, m.index) + '\u0001'.repeat(m[0].length) + rest.slice(m.index + m[0].length);
    }
  }
  return found.sort((a, b) => a.start - b.start);
}

function findTime(text, ctx) {
  const pattern = rx(`${L}(?:(?:${DEADLINE}) )?(?:(?:vào|lúc|từ|khoảng|trước) )*(\\d{1,2})(?:\\s*(?:giờ|h|g)(?:\\s*(\\d{2})(?: phút)?| rưỡi)?|:(\\d{2}))(?:\\s*(${PERIOD}))?${R}`, ctx.bare, 'giu');
  for (const m of text.matchAll(pattern)) {
    if (rx('(?:trong|suốt|mất|hết)(?: khoảng)? $', ctx.bare).test(text.slice(0, m.index))) continue; // "trong 2 giờ" là thời lượng.
    if (rx('^ (?:nữa|đồng hồ|liền|học|chuẩn)', ctx.bare).test(text.slice(m.index + m[0].length))) continue;
    const hour = Number(m[1]);
    const minute = Number(m[2] ?? m[3] ?? (rx('rưỡi', ctx.bare).test(m[0]) ? 30 : 0));
    if (hour > 23 || minute > 59) continue;
    return { start: m.index, end: m.index + m[0].length, hour, minute, period: m[4] && strip(m[4].toLowerCase()) };
  }
  return null;
}

const clock = (time, period) => {
  if (!time) return null;
  const p = time.period ?? period;
  let { hour } = time;
  if (hour < 12 && ((p === 'chieu' || p === 'toi') || (p === 'trua' && hour < 4))) hour += 12;
  return `${String(hour).padStart(2, '0')}:${String(time.minute).padStart(2, '0')}`;
};

// --- Người được giao ---
const NAME = '\\p{Lu}[\\p{L}\\p{N}]*(?:\\s+\\p{Lu}[\\p{L}\\p{N}]*){0,4}';
const CAPS = `${NAME}(?:(?:\\s*,|\\s+(?:và|va))\\s+${NAME})*`;

function readPerson(text, ctx) {
  const lower = text.toLowerCase();
  // Tên từng dùng được ưu tiên, kể cả khi gõ chữ thường.
  const known = [...ctx.people].sort((a, b) => b.length - a.length)
    .find((p) => lower.startsWith(p.toLowerCase()) && !/^[\p{L}\p{N}]/u.test(lower.slice(p.length)));
  if (known) return { name: known, length: known.length };
  const title = rx(`^(?:${PEOPLE}) `, ctx.bare).exec(text);
  const rest = text.slice(title?.[0].length ?? 0);
  const unit = !title && rx(`^(?:${UNITS})${R}`, ctx.bare).exec(rest);
  if (unit) {
    const usual = rx(`^ (?:${UNIT_NAMES})${R}`, ctx.bare).exec(rest.slice(unit[0].length));
    if (usual) return { name: unit[0] + usual[0], length: unit[0].length + usual[0].length };
    const stop = rx(`(?:[,.;:]|${L}(?:${VERBS}|${DEADLINE}|vào|lúc|trong|để|phụ trách|thực hiện|ngày|tuần|\\d+)${R})`, ctx.bare).exec(rest.slice(unit[0].length));
    const name = rest.slice(0, stop ? unit[0].length + stop.index : undefined).trim().split(/\s+/).slice(0, 7).join(' ');
    return { name, length: name.length };
  }
  const caps = new RegExp(`^${CAPS}`, 'u').exec(rest);
  if (caps) return { name: (title?.[0] ?? '') + caps[0], length: (title?.[0].length ?? 0) + caps[0].length };
  if (title) {
    const one = /^[\p{L}\p{N}]+/u.exec(rest);
    if (one && !rx(`^(?:${VERBS}|${FUTURE}|đã|đang|vừa|mới|chưa|cũng|xin|có|được)${R}`, ctx.bare).test(rest)) return { name: title[0] + one[0], length: title[0].length + one[0].length };
  }
  return null;
}

const tidyPerson = (name) => name.trim().replace(/\s+/g, ' ').replace(/^\p{Ll}/u, (ch) => ch.toUpperCase());

function findAssignee(text, ctx) {
  // "giao (việc) (cho) Lan soạn báo cáo", "nhờ anh Nam in tài liệu"
  let m = rx(`${L}(?:đã |sẽ |cần |vừa |phải )*(?:${ASSIGN})(?: việc)?(?: cho)? `, ctx.bare).exec(text);
  if (m) {
    const person = readPerson(text.slice(m.index + m[0].length), ctx);
    if (person) {
      const end = m.index + m[0].length + person.length;
      const filler = rx('^(?:\\s*[:,]?\\s*(?:là |để |phụ trách |chịu trách nhiệm |thực hiện ))?', ctx.bare).exec(text.slice(end))[0].length;
      return { name: person.name, text: `${text.slice(0, m.index)} ${text.slice(end + filler)}` };
    }
  }
  // "giao báo cáo tài chính cho anh Nam"
  m = rx(`${L}(?:đã |sẽ |cần |vừa |phải )*(?:giao(?! (?:ban|lưu|dịch|thông|tiếp))|phân công) (.+?) cho `, ctx.bare).exec(text);
  if (m) {
    const at = m.index + m[0].length;
    const person = readPerson(text.slice(at), ctx);
    if (person) return { name: person.name, text: `${text.slice(0, m.index)} ${m[1]} ${text.slice(at + person.length)}` };
  }
  // "Anh Nam phụ trách âm thanh", "Chị Lan làm báo cáo"
  const person = readPerson(text.trimStart(), ctx);
  if (person) {
    const after = text.trimStart().slice(person.length);
    const own = rx(`^(?:${PEOPLE}|${UNITS}) `, ctx.bare).test(text.trimStart()) || ctx.people.includes(person.name);
    m = rx(own ? `^ (?:sẽ |cần |phải |đã )?(?:phụ trách|chịu trách nhiệm|lo|làm|(?=(?:${VERBS})${R}))` : '^ (?:sẽ )?(?:phụ trách|chịu trách nhiệm)', ctx.bare).exec(after);
    if (m) {
      const state = rx('^ (?:đã|sẽ|cần|phải) ', ctx.bare).exec(after)?.[0] ?? '';
      return { name: person.name, text: state + after.slice(m[0].length) };
    }
  }
  return null;
}

// --- Trạng thái ---
function readStatus(text, ctx) {
  const lead = text.trim().replace(rx(`^(?:(?:${LINKS}|${SUBJECT}|hôm nay)[ ,]+)+`, ctx.bare), '');
  const has = (source) => rx(source, ctx.bare).test(lead);
  if (has(`${L}chưa${R}`)) return 'todo';
  if (has(`^(?:cũng )?(?:${FUTURE}|đừng quên)${R}`)) return 'todo';
  const verb = rx(`${L}(?!báo cáo|đánh giá|thông báo)(?:${VERBS})${R}`, ctx.bare).exec(lead)?.index ?? Infinity;
  const before = (source) => { const m = rx(source, ctx.bare).exec(lead); return Boolean(m) && m.index < verb; };
  if (before(`${L}đang${R}`)) return 'doing';
  if (before(`${L}(?:đã|vừa mới|vừa|mới)${R}`)) return 'done';
  if (has(`${L}(?:xong xuôi|xong rồi|xong|rồi|hoàn tất)[ .!]*$`)) return 'done';
  if (has(`^(?:${VERBS}) xong${R}`)) return 'done';
  return null;
}

function cleanTitle(text, ctx, done) {
  let out = text.replace(/\u0001/g, ' ').replace(/\s+/g, ' ').trim();
  const head = rx(`^(?:[\\s,.:;–-]+|(?:${LINKS}|cũng|${SUBJECT}|${FUTURE}|đừng quên|đã|vừa mới|vừa|mới|đang|chưa|là|việc|có)(?=[ ,:]|$))`, ctx.bare);
  const tail = rx(`(?:[\\s,.:;–-]+|(?:^| )(?:${DEADLINE}|chưa xong|chưa làm|chưa hoàn thành|đã xong|xong xuôi|xong rồi|xong|rồi|hoàn tất|nhé|nha|ạ|vào|lúc|trong|từ|đến|và|gấp|quan trọng|ưu tiên|khẩn cấp|khẩn trương|thì|là|đang làm))$`, ctx.bare);
  for (let prev; prev !== out;) { prev = out; out = out.replace(head, ''); }
  for (let prev; prev !== out;) { prev = out; out = out.replace(tail, ''); }
  if (done) out = out.replace(rx(`^((?:${VERBS})) xong${R}`, ctx.bare), '$1');
  out = out.replace(/\s+([,.;:])/g, '$1').replace(/,(?:\s*,)+/g, ',').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
  return out.charAt(0).toUpperCase() + out.slice(1);
}

function readSegment(raw, ctx) {
  const assigned = findAssignee(raw, ctx);
  let text = assigned?.text ?? raw;
  // Bỏ ngày ra trước để "chiều nay sẽ gọi" vẫn thấy chữ "sẽ" ở đầu.
  const plainText = findDates(text, ctx).reduce((s, d) => s.slice(0, d.start) + ' '.repeat(d.end - d.start) + s.slice(d.end), text).replace(/ +/g, ' ');
  const status = readStatus(plainText, ctx) ?? (assigned ? 'todo' : null);
  const done = status === 'done' || (status === null && ctx.inherited === 'done');
  const dates = findDates(text, { ...ctx, done });
  const picked = dates.find((d) => d.deadline) ?? dates[0];
  const blank = (s, part) => s.slice(0, part.start) + '\u0001'.repeat(part.end - part.start) + s.slice(part.end);
  const dateLast = Boolean(picked && !/[\p{L}\p{N}]/u.test(text.slice(picked.end)));
  if (picked) text = blank(text, picked);
  const time = findTime(text, ctx);
  if (time && !done) text = blank(text, time);
  const high = rx(`${L}(?:gấp|khẩn|khẩn cấp|quan trọng|ưu tiên|ngay lập tức)${R}`, ctx.bare).test(raw);
  return {
    title: cleanTitle(text, ctx, done), status, day: picked?.day ?? null, period: picked?.period, time,
    deadline: Boolean(picked?.deadline), dateLast,
    assignee: assigned ? tidyPerson(assigned.name) : '', high,
    pending: rx(`${L}chưa${R}`, ctx.bare).test(raw),
  };
}

// --- Tách câu ---
function splitSentences(text) {
  return text.split(/\r?\n/).flatMap((line) => line
    .replace(/^\s*(?:[-*•+–]|\d{1,2}[.)](?=\s))\s*/, '')
    // Không cắt ở dấu chấm trong "12.5", "TP. Thanh Hóa", "ThS. Lan".
    .split(/;|(?<!(?:^|[^\p{L}])(?:tp|ths|ts|pgs|gs|đ\/c|q|p|v\.v))[.!?…]+(?=\s|$)/iu))
    .map((s) => s.trim()).filter((s) => /[\p{L}\p{N}]/u.test(s));
}

function splitClauses(sentence, ctx) {
  const day = DATE_RULES.map(([s]) => s).join('|');
  const start = `(?:(?:${SUBJECT}) )?(?:(?:cũng|đã|đang|sẽ|cần|phải|vừa|mới|chưa) )*`;
  const opener = `(?:${start}(?:${VERBS}|chưa|đã|đang|sẽ|cần|phải)|(?:${PERIOD}|đêm) (?:hôm )?(?:nay|mai|qua)|${day}|(?:vào|đến|trước|lúc) |(?:${PEOPLE}) \\p{L}+ (?:\\p{L}+ )?(?:sẽ |cần |phải )?(?:phụ trách|chịu trách nhiệm|lo|làm)|(?:giao|nhờ) |sắp |\\d{1,2}\\s*(?:h|giờ))${R}`;
  const pattern = rx(`\\s*,\\s*(?:(?:${LINKS}) )?(?=${opener})|\\s*,\\s*(?:sau đó|còn|ngoài ra|nhưng|đồng thời) |\\s+(?:và sau đó|sau đó|rồi|và|nhưng|đồng thời) (?=${opener})`, ctx.bare, 'giu');
  const parts = [];
  let from = 0;
  for (const m of sentence.matchAll(pattern)) {
    if (m.index < from) continue;
    parts.push({ text: sentence.slice(from, m.index), join: parts.length ? parts.join : '' });
    from = m.index + m[0].length;
    parts.join = rx('và', ctx.bare).test(m[0]) && !m[0].includes(',') ? 'and' : 'other';
  }
  parts.push({ text: sentence.slice(from), join: parts.join ?? '' });
  return parts;
}

const countWords = (s) => (s.match(/[\p{L}\p{N}]+/gu) ?? []).length;

// Lời nói được chuyển thành chữ thường không có dấu câu. Thêm dấu chấm ở chỗ bắt đầu một việc khác:
// "... tháng 12 ngày mai họp ...", "... giao cho Lan ...", "... tôi cần ...".
const SPOKEN_DAY = `(?:sáng|trưa|chiều|tối|đêm) (?:hôm )?(?:nay|qua|mai)|hôm nay|hôm qua|ngày mai|ngày kia|tuần sau|tuần tới|(?:${WEEKDAY})(?: tuần sau| tuần tới| tuần này| này| tới)?`;
const LEAD = `(?:(?:${SUBJECT}) )?(?:(?:${FUTURE}|đã|đang|vừa|mới|chưa) )*`;

function punctuate(text, bare) {
  let out = text
    .replace(rx(` *${L}(?:dấu chấm|xuống dòng|việc tiếp theo(?: là)?)${R}[ ,.]*`, bare, 'giu'), '. ')
    .replace(rx(` *${L}dấu phẩy${R}[ ,]*`, bare, 'giu'), ', ')
    // Ngập ngừng sau tên người: "giao cho chị Lan, soạn kế hoạch".
    .replace(rx(`(${L}(?:giao việc cho|giao cho|phân công cho|phân công|nhờ) (?:(?:${PEOPLE}) )?(?!(?:${VERBS})${R})[\\p{L}]+(?: (?!(?:${VERBS})${R})[\\p{L}]+){0,3}) *,`, bare, 'giu'), '$1');
  const breaks = [
    `(?:${SPOKEN_DAY}) (?:(?:lúc )?\\d{1,2} ?(?:giờ|h)(?: \\d{2}(?: phút)?| rưỡi)? )?${LEAD}(?:${VERBS})${R}`,
    `(?:(?:${SUBJECT}) )?(?:đã |sẽ |cần |phải )?(?:giao việc cho|giao cho|phân công|nhờ) `,
    `(?:${SUBJECT}) (?:${FUTURE}|đã|đang|vừa|còn|chưa) `,
  ];
  // Không cắt khi phần trước còn dở: "trước | ngày mai", "hôm nay | tôi đã", "và | giao cho".
  const openSource = (extra) => rx(`(?:^|[.,;:\\n]|${L}(?:vào|trước|từ|đến|tới|hạn|hạn chót|chậm nhất|muộn nhất|trong|là|lúc|ngày|buổi|cho|của|để|${extra}${LINKS}|${SPOKEN_DAY}|${SUBJECT}|${FUTURE}|đã|đang|vừa|mới|chưa|sáng|trưa|chiều|tối)) *$`, bare);
  // "8 giờ | sáng mai" còn dở, nhưng "lúc 8 giờ | giao cho Lan" thì đã trọn.
  const open = [openSource('\\d+ (?:giờ|h)|'), openSource(''), openSource('')];
  // "hôm qua | ngày mai đi": hai ngày liền nhau thì ngày sau mở đầu việc mới.
  const day = rx(`${L}(?:${SPOKEN_DAY}) *$`, bare);
  for (const [i, source] of breaks.entries()) {
    out = out.replace(rx(` +(?=${source})`, bare, 'giu'), (gap, index) => {
      const before = out.slice(0, index);
      if (open[i].test(before) && !(i === 0 && day.test(before))) return gap;
      return '. ';
    });
  }
  return out;
}

export function parseTasks(input, { today = currentDay(), people = [], spoken = false } = {}) {
  const raw = String(input ?? '').normalize('NFC').replace(/[\u0001\t\u00a0]/g, ' ');
  const bare = raw === strip(raw);
  const text = spoken ? punctuate(raw, bare) : raw;
  const base = { today, bare, people };
  const items = [];
  let heading = {};
  let nextWeek = false;

  for (const sentence of splitSentences(text)) {
    // "Hôm nay đã làm: họp, soạn công văn" hoặc một dòng tiêu đề "Tuần sau:".
    let body = sentence;
    base.nextWeek = nextWeek;
    const colon = /^([^:]{2,60}):(?!\d)\s*/.exec(sentence);
    if (colon) {
      const head = readSegment(colon[1], base);
      const label = rx('^(?:(?:các )?(?:công việc|việc|những việc|nội dung|kế hoạch|làm|cần làm|hoàn thành|được|như sau|gồm|sẽ làm|đã làm|phải làm)[ ,]*)*$', bare).test(head.title);
      if (label && (head.day || head.status || head.title)) {
        heading = { status: head.status, day: head.day, period: head.period };
        nextWeek = rx('tuần (?:sau|tới)', bare).test(colon[1]);
        base.nextWeek = nextWeek;
        body = sentence.slice(colon[0].length);
        if (!body.trim()) continue;
      }
    }

    // Ghép lại những mảnh quá ngắn: "họp và làm việc với khoa" vẫn là một việc.
    const clauses = [];
    for (const part of splitClauses(body, base)) {
      const seg = readSegment(part.text, base);
      const own = seg.day || seg.time || seg.status || seg.assignee;
      const prev = clauses.at(-1);
      const weak = seg.title && countWords(seg.title) < 2 && !own;
      const prevWeak = prev && prev.seg.title && countWords(prev.seg.title) < 2 && part.join === 'and' && !own
        && !(prev.seg.day || prev.seg.time || prev.seg.assignee);
      if (prev && (weak || prevWeak)) {
        prev.text += `${part.join === 'and' ? (bare ? ' va ' : ' và ') : ', '}${part.text}`;
        prev.seg = readSegment(prev.text, base);
      } else clauses.push({ text: part.text, join: part.join, seg });
    }

    let context = { ...heading };
    const made = [];
    for (const clause of clauses) {
      let { seg } = clause;
      if (seg.status === null && context.status === 'done') seg = readSegment(clause.text, { ...base, inherited: 'done' });
      if (!seg.title) { // Mảnh chỉ có ngày, giờ hoặc trạng thái: bổ sung cho việc liền trước, hoặc làm bối cảnh.
        const last = made.at(-1);
        if (last && (seg.deadline || !last.day)) {
          if (seg.day) Object.assign(last, { day: seg.day, deadline: seg.deadline, dateLast: true });
          if (seg.time) last.time = seg.time;
          last.period ??= seg.period;
          if (seg.status) last.status = seg.status;
        } else if (last && seg.time && !last.time) last.time = seg.time;
        else context = { status: seg.status ?? context.status, day: seg.day ?? context.day, period: seg.period ?? context.period };
        last && (last.high ||= seg.high);
        continue;
      }
      const item = { ...seg, source: sentence };
      item.ownStatus = seg.status !== null;
      const past = seg.day && seg.day < today && !seg.deadline;
      item.status ??= past ? 'done' : seg.day && seg.day > today ? 'todo' : context.status ?? 'todo';
      // Việc đã làm và việc sắp làm không dùng chung ngày.
      const share = context.day && (item.status === 'done') === (context.day < today || (context.day === today && context.status === 'done')) ;
      if (!item.day && !seg.pending && (share || (context.day === today && item.status !== 'done') || (context.day && !context.status && item.status !== 'done' && context.day >= today))) {
        item.day = context.day;
        item.period ??= context.period;
      }
      // "Soạn báo cáo và gửi cho sếp trước thứ 6": hạn ở cuối áp dụng cho cả hai.
      const prev = made.at(-1);
      if (prev && clause.join === 'and' && !prev.day && item.status === prev.status && seg.dateLast && !item.ownStatus) {
        prev.day = item.day;
      }
      made.push(item);
      context = { status: item.status, day: seg.deadline ? context.day : item.day ?? context.day, period: seg.deadline ? context.period : item.period ?? context.period };
    }
    // "Anh Tuấn làm sân khấu, chị Lan lo âm thanh, hạn 28/12": hạn chung cho cả câu.
    const last = made.at(-1);
    if (last?.deadline && last.dateLast && rx(`, *(?:${DEADLINE})${R}[^,]*$`, bare).test(body)) {
      for (const it of made) if (it.status !== 'done') it.day ??= last.day;
    }
    items.push(...made);
  }

  return items.slice(0, 100).map((it) => {
    const done = it.status === 'done';
    const time = done ? null : clock(it.time, it.period);
    return {
      title: it.title.slice(0, 300),
      status: it.status,
      dueDate: done ? null : it.day ?? (time ? today : null),
      dueTime: time,
      doneDate: done ? (it.day && it.day <= today ? it.day : today) : null,
      assigneeName: it.assignee.slice(0, 100),
      priority: it.high ? 'high' : 'normal',
      source: it.source.slice(0, 1000),
    };
  });
}
