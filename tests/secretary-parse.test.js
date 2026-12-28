import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseTasks } from '../services/secretary-parse.js';

// Chủ nhật 27/12/2026.
const today = '2026-12-27';
const read = (text, people = [], day = today) => parseTasks(text, { today: day, people })
  .map((t) => [t.status, t.dueDate ?? t.doneDate, t.dueTime, t.assigneeName, t.title]);
const check = (text, expected, people, day) => test(text.split('\n')[0], () => assert.deepEqual(read(text, people, day), expected));

check('Hôm nay tôi đã họp giao ban, soạn công văn gửi các khoa và gửi báo cáo tháng 12 cho Ban Giám hiệu.', [
  ['done', '2026-12-27', null, '', 'Họp giao ban'],
  ['done', '2026-12-27', null, '', 'Soạn công văn gửi các khoa'],
  ['done', '2026-12-27', null, '', 'Gửi báo cáo tháng 12 cho Ban Giám hiệu']]);
check('Ngày mai họp lúc 8h và gửi giấy mời cho đại biểu', [
  ['todo', '2026-12-28', '08:00', '', 'Họp'], ['todo', '2026-12-28', null, '', 'Gửi giấy mời cho đại biểu']]);
check('Giao cho Lan soạn kế hoạch Tết sinh viên, hạn 30/12.', [['todo', '2026-12-30', null, 'Lan', 'Soạn kế hoạch Tết sinh viên']]);
check('giao báo cáo tài chính cho anh Nam trước thứ 6 tuần sau', [['todo', '2027-01-01', null, 'Anh Nam', 'Báo cáo tài chính']]);
check('Nhờ chị Hương in 50 bộ tài liệu, xong trước 15h chiều mai', [['todo', '2026-12-28', '15:00', 'Chị Hương', 'In 50 bộ tài liệu']]);
check('Anh Tuấn làm sân khấu, chị Lan lo âm thanh, hạn 28/12', [
  ['todo', '2026-12-28', null, 'Anh Tuấn', 'Sân khấu'], ['todo', '2026-12-28', null, 'Chị Lan', 'Âm thanh']]);
check('giao cho phòng đào tạo lập danh sách lớp trước cuối tuần sau', [['todo', '2027-01-01', null, 'Phòng đào tạo', 'Lập danh sách lớp']]);
check('Hôm qua đã nộp hồ sơ. Đang làm slide hội nghị. Báo cáo quý chưa xong.', [
  ['done', '2026-12-26', null, '', 'Nộp hồ sơ'], ['doing', null, null, '', 'Làm slide hội nghị'], ['todo', null, null, '', 'Báo cáo quý']]);
check('Sáng nay tôi họp xong rồi gửi biên bản cho mọi người, chiều nay sẽ gọi điện cho nhà in', [
  ['done', '2026-12-27', null, '', 'Họp'], ['done', '2026-12-27', null, '', 'Gửi biên bản cho mọi người'], ['todo', '2026-12-27', null, '', 'Gọi điện cho nhà in']]);
check('Đã làm:\n- Họp chi đoàn\n- Dọn kho\nTuần sau:\n- Thứ 4 gặp nhà tài trợ lúc 3h chiều', [
  ['done', '2026-12-29', null, '', 'Họp chi đoàn'], ['done', '2026-12-29', null, '', 'Dọn kho'], ['todo', '2027-01-06', '15:00', '', 'Gặp nhà tài trợ']], [], '2026-12-29');
check('ngay mai hop luc 8h, giao cho Lan soan bao cao truoc thu 6', [
  ['todo', '2026-12-28', '08:00', '', 'Hop'], ['todo', '2027-01-01', null, 'Lan', 'Soan bao cao']]);
check('Xử lý công văn số 12/11 của tỉnh trong 3 ngày nữa', [['todo', '2026-12-30', null, '', 'Xử lý công văn số 12/11 của tỉnh']]);
check('Tôi cần gọi điện cho chị Mai', [['todo', null, null, '', 'Gọi điện cho chị Mai']]);
check('Mua giấy, mực, bút cho văn phòng trước ngày 5', [['todo', '2027-01-05', null, '', 'Mua giấy, mực, bút cho văn phòng']]);
check('Kiểm tra email trong 2 giờ', [['todo', null, null, '', 'Kiểm tra email trong 2 giờ']]);
check('nhờ lan soạn thư mời', [['todo', null, null, 'Lan', 'Soạn thư mời']], ['Lan']);

const say = (text, expected) => test(`nói: ${text}`, () => assert.deepEqual(parseTasks(text, { today, spoken: true })
  .map((t) => [t.status, t.dueDate ?? t.doneDate, t.dueTime, t.assigneeName, t.title]), expected));
say('hôm nay tôi đã họp giao ban và gửi báo cáo tháng 12 ngày mai họp với phòng đào tạo lúc 8 giờ giao cho chị Lan, soạn kế hoạch Tết hạn thứ sáu', [
  ['done', '2026-12-27', null, '', 'Họp giao ban'], ['done', '2026-12-27', null, '', 'Gửi báo cáo tháng 12'],
  ['todo', '2026-12-28', '08:00', '', 'Họp với phòng đào tạo'], ['todo', '2027-01-01', null, 'Chị Lan', 'Soạn kế hoạch Tết']]);
say('đã gửi báo cáo cho trường hôm qua ngày mai đi công tác Hà Nội', [
  ['done', '2026-12-26', null, '', 'Gửi báo cáo cho trường'], ['todo', '2026-12-28', null, '', 'Đi công tác Hà Nội']]);
say('tôi đang làm slide hội nghị tôi cần gọi điện cho nhà in trước ngày mùng 5 tháng 1', [
  ['doing', null, null, '', 'Làm slide hội nghị'], ['todo', '2027-01-05', null, '', 'Gọi điện cho nhà in']]);
say('gửi báo cáo cho trường trước ngày mai', [['todo', '2026-12-28', null, '', 'Gửi báo cáo cho trường']]);
say('họp với đoàn trường 8 giờ 30 phút sáng thứ bảy', [['todo', '2027-01-02', '08:30', '', 'Họp với đoàn trường']]);

test('không ghi năm thì chọn năm gần nhất, ngày không có thật thì bỏ qua', () => {
  assert.equal(read('Nộp quyết toán trước 15/1')[0][1], '2027-01-15');
  assert.equal(read('Đã nộp quyết toán ngày 15/1')[0][1], '2026-01-15');
  assert.equal(read('Nộp quyết toán trước 31/2')[0][1], null);
});
test('đoạn trống, ký hiệu lạ và đoạn dài không làm hỏng bộ tách', () => {
  assert.deepEqual(parseTasks(' \n ... '), []);
  assert.deepEqual(parseTasks(null), []);
  const started = Date.now();
  parseTasks('đã giao việc cho và sau đó, '.repeat(180));
  parseTasks('A '.repeat(2500));
  parseTasks(`giao ${'việc '.repeat(990)}`);
  parseTasks(' '.repeat(4990) + 'x');
  parseTasks('1/'.repeat(2500));
  for (const text of ['ngày mai họp '.repeat(380), 'giao cho '.repeat(550), 'hôm nay tôi đã '.repeat(330), 'nhờ a b c d '.repeat(400)]) parseTasks(text, { spoken: true });
  assert.ok(Date.now() - started < 3000, `mất ${Date.now() - started} ms`);
});
