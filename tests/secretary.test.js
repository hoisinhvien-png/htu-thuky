import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { addDays, today } from '../services/secretary-dates.js';
import { account, boot } from './helper.js';

let t;
let owner;
let lan;
let mail;
const inbox = [];
const now = today();
const add = (who, ...items) => who.call('POST', '/api/secretary/tasks', { items });
const list = async (who) => (await who.call('GET', '/api/secretary/tasks')).body.tasks;
const find = async (who, title) => (await list(who)).find((x) => x.title === title);

before(async () => {
  Object.assign(process.env, { SMTP_USER: 'thu.ky@example.com', SMTP_PASS: 'x', CRON_SECRET: 'bi-mat-cua-cron-123' });
  t = await boot(process.env.TEST_DATABASE_URL ? { DATABASE_URL: process.env.TEST_DATABASE_URL } : {});
  if (process.env.TEST_DATABASE_URL) {
    const db = await t.getDb();
    for (const name of ['users', 'login_attempts', 'oauth_states']) await db.run(`DELETE FROM ${name}`);
  }
  mail = await import('../services/secretary-mail.js');
  mail.useSender(async (message) => { inbox.push(message); });
  owner = t.client();
  lan = t.client();
  assert.equal((await owner.call('POST', '/api/auth/register', (await account(t.crypt, 'dung')).body)).status, 201);
  assert.equal((await lan.call('POST', '/api/auth/register', (await account(t.crypt, 'lan')).body)).status, 201);
});
after(() => t.close());

test('chưa đăng nhập thì không dùng được', async () => {
  const guest = t.client();
  for (const [method, url] of [['GET', '/tasks'], ['POST', '/parse'], ['POST', '/tasks'], ['GET', '/badge'], ['GET', `/report?from=${now}&to=${now}`], ['GET', '/mail'], ['GET', '/cron']]) {
    assert.equal((await guest.call(method, `/api/secretary${url}`, method === 'POST' ? {} : undefined)).status, 401, url);
  }
});

test('tách câu không lưu gì, lưu rồi mới có trong danh sách', async () => {
  const { items } = (await owner.call('POST', '/api/secretary/parse', { text: 'Hôm nay đã họp giao ban, mai gửi báo cáo cho trường' })).body;
  assert.equal(items.length, 2);
  assert.equal((await list(owner)).length, 0);
  assert.equal((await add(owner, ...items)).body.added, 2);
  assert.deepEqual((await list(owner)).map((x) => [x.title, x.status, x.doneDate, x.dueDate]),
    [['Họp giao ban', 'done', now, null], ['Gửi báo cáo cho trường', 'todo', null, addDays(now, 1)]]);
  assert.equal((await owner.call('POST', '/api/secretary/parse', { text: ' ' })).status, 400);
});

test('từ chối dữ liệu sai', async () => {
  for (const bad of [{ title: '' }, { title: 'x'.repeat(301) }, { title: 'a', status: 'khac' }, { title: 'a', dueDate: '2026-02-31' }, { title: 'a', dueDate: now, dueTime: '25:00' },
    { title: 'a', remindDays: 99 }, { title: 'a', assigneeAccount: 'khong-co' }, { title: 'a', assigneeAccount: 'dung' }, { title: 'a', assigneeAccount: 'lan@example.com' }]) {
    assert.equal((await add(owner, bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal((await owner.call('POST', '/api/secretary/tasks', { items: [] })).status, 400);
});

test('tài khoản khác không xem, sửa hay xóa được', async () => {
  const { id } = await find(owner, 'Gửi báo cáo cho trường');
  assert.equal((await list(lan)).length, 0);
  assert.equal((await lan.call('PUT', `/api/secretary/tasks/${id}`, { title: 'chiếm' })).status, 404);
  assert.equal((await lan.call('PUT', `/api/secretary/tasks/${id}/status`, { status: 'done' })).status, 404);
  assert.equal((await lan.call('PUT', `/api/secretary/tasks/${id}/response`, { state: 'accepted' })).status, 404);
  assert.equal((await lan.call('DELETE', `/api/secretary/tasks/${id}`)).status, 404);
});

test('giao việc: người nhận thấy, báo tiến độ, không sửa nội dung; từ chối thì mất khỏi danh sách', async () => {
  await add(owner, { title: 'Soạn kế hoạch', dueDate: addDays(now, 3), assigneeName: 'Chị Lan', assigneeAccount: '@LAN', source: 'câu gốc riêng' }, { title: 'In tài liệu', assigneeName: 'Chị Lan', assigneeAccount: 'lan' });
  const got = await find(lan, 'Soạn kế hoạch');
  assert.equal(got.mine, false);
  assert.equal(got.ownerName, 'Người dung');
  assert.equal(got.source, '', 'không lộ câu gốc của người giao');
  assert.equal((await lan.call('GET', '/api/secretary/badge')).body.count, 2);
  assert.equal((await lan.call('PUT', `/api/secretary/tasks/${got.id}`, { title: 'đổi' })).status, 403);
  assert.equal((await lan.call('DELETE', `/api/secretary/tasks/${got.id}`)).status, 403);
  await lan.call('PUT', `/api/secretary/tasks/${got.id}/status`, { status: 'doing' });
  await lan.call('PUT', `/api/secretary/tasks/${got.id}/response`, { reply: 'Mai em gửi' });
  const seen = await find(owner, 'Soạn kế hoạch');
  assert.deepEqual([seen.status, seen.assignState, seen.reply], ['doing', 'accepted', 'Mai em gửi']);
  assert.equal((await owner.call('PUT', `/api/secretary/tasks/${got.id}/response`, { state: 'accepted' })).status, 403);

  // Sửa mà giữ nguyên người nhận thì không phải nhận lại; đổi người thì người cũ không còn thấy.
  await owner.call('PUT', `/api/secretary/tasks/${got.id}`, { ...seen, title: 'Soạn kế hoạch Tết' });
  assert.equal((await find(owner, 'Soạn kế hoạch Tết')).assignState, 'accepted');
  const second = await find(lan, 'In tài liệu');
  await lan.call('PUT', `/api/secretary/tasks/${second.id}/response`, { state: 'declined' });
  assert.equal(await find(lan, 'In tài liệu'), undefined);
  assert.equal((await find(owner, 'In tài liệu')).assignState, 'declined');
  assert.equal((await lan.call('PUT', `/api/secretary/tasks/${second.id}/status`, { status: 'done' })).status, 404);
  await owner.call('PUT', `/api/secretary/tasks/${got.id}`, { title: 'Soạn kế hoạch Tết', assigneeName: '', assigneeAccount: '' });
  assert.equal((await list(lan)).length, 0);
});

test('lần sau nhắc tên quen thì tự nhận ra tài khoản', async () => {
  const { items } = (await owner.call('POST', '/api/secretary/parse', { text: 'giao cho chị Lan mua hoa trước ngày mai' })).body;
  assert.deepEqual([items[0].assigneeName, items[0].assigneeAccount, items[0].title], ['Chị Lan', 'lan', 'Mua hoa']);
});

test('mức nhắc theo hạn và số ngày nhắc trước', async () => {
  await add(owner, { title: 'Trễ', dueDate: addDays(now, -2) }, { title: 'Nay', dueDate: now }, { title: 'Gần', dueDate: addDays(now, 3), remindDays: 3 },
    { title: 'Xa', dueDate: addDays(now, 3) }, { title: 'Xong rồi', dueDate: addDays(now, -2), status: 'done' });
  const alerts = Object.fromEntries((await list(owner)).map((x) => [x.title, x.alert]));
  assert.deepEqual([alerts['Trễ'], alerts.Nay, alerts['Gần'], alerts.Xa, alerts['Xong rồi']], ['overdue', 'today', 'soon', '', '']);
});

test('báo cáo Excel là tệp xlsx, chỉ có dữ liệu của mình', async () => {
  await add(lan, { title: 'Việc riêng của Lan' });
  const res = await fetch(`${t.base}/api/secretary/report?from=${addDays(now, -30)}&to=${now}`, { headers: { cookie: owner.jar.cookie } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  assert.equal(Buffer.from(await res.arrayBuffer()).subarray(0, 2).toString(), 'PK');
  for (const query of ['from=x&to=y', `from=${now}&to=${addDays(now, -1)}`, '']) assert.equal((await owner.call('GET', `/api/secretary/report?${query}`)).status, 400);
});

test('email nhắc việc: phải xác nhận bằng mã, mỗi ngày một thư', async () => {
  const cron = (secret) => t.client().call('GET', '/api/secretary/cron', undefined, { authorization: `Bearer ${secret}` });
  assert.equal((await owner.call('POST', '/api/secretary/mail', { email: 'dung@example.com' })).status, 200);
  assert.equal((await owner.call('POST', '/api/secretary/mail', { email: 'dung@example.com' })).status, 429, 'không gửi mã liên tục');
  const code = /là (\d{6})/.exec(inbox.at(-1).text)[1];
  assert.equal((await cron('bi-mat-cua-cron-123')).body.sent, 0, 'chưa xác nhận thì chưa gửi');
  assert.equal((await owner.call('POST', '/api/secretary/mail/confirm', { code: code === '000000' ? '000001' : '000000' })).status, 400);
  assert.equal((await owner.call('POST', '/api/secretary/mail/confirm', { code })).status, 200);
  assert.equal((await cron('sai')).status, 401);
  assert.equal((await cron('bi-mat-cua-cron-123')).body.sent, 1);
  assert.equal((await cron('bi-mat-cua-cron-123')).body.sent, 0, 'chạy lại không gửi trùng');
  const { to, text } = inbox.at(-1);
  assert.equal(to, 'dung@example.com');
  for (const word of ['Trễ', 'Nay', 'Gần']) assert.ok(text.includes(word));
  assert.ok(!text.includes('Xa ') && !text.includes('Việc riêng của Lan'));
  await owner.call('DELETE', '/api/secretary/mail');
  assert.deepEqual((await owner.call('GET', '/api/secretary/mail')).body, { available: true, email: '', verified: false });
});

test('nhập sai mã năm lần thì mã đúng cũng không dùng được', async () => {
  await lan.call('POST', '/api/secretary/mail', { email: 'lan@example.com' });
  const code = /là (\d{6})/.exec(inbox.at(-1).text)[1];
  for (let i = 0; i < 5; i += 1) await lan.call('POST', '/api/secretary/mail/confirm', { code: 'sai' });
  assert.equal((await lan.call('POST', '/api/secretary/mail/confirm', { code })).status, 429);
});
