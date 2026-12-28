// Ngày giờ theo múi giờ Việt Nam. Ngày luôn ở dạng chuỗi "YYYY-MM-DD" nên không bị lệch theo múi giờ máy chủ.
const DAY = 86_400_000;
const ZONE = 7 * 3_600_000; // Việt Nam không đổi giờ theo mùa.

export const today = (now = Date.now()) => new Date(now + ZONE).toISOString().slice(0, 10);
export const addDays = (day, n) => new Date(Date.parse(day) + n * DAY).toISOString().slice(0, 10);
export const daysBetween = (from, to) => Math.round((Date.parse(to) - Date.parse(from)) / DAY);
export const weekday = (day) => new Date(day).getUTCDay() || 7; // Thứ hai = 1, chủ nhật = 7.
export const showDate = (day) => (day ? day.split('-').reverse().join('/') : '');

// Trả về null nếu ngày không có thật (ví dụ 31/2).
export function makeDay(year, month, day) {
  const text = [String(year).padStart(4, '0'), String(month).padStart(2, '0'), String(day).padStart(2, '0')].join('-');
  const time = Date.parse(text);
  return !Number.isNaN(time) && new Date(time).toISOString().startsWith(text) ? text : null;
}
export const isDay = (text) => typeof text === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(text)
  && makeDay(...text.split('-').map(Number)) === text;
export const isTime = (text) => typeof text === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(text);
export const endOfMonth = (day, plus = 0) => {
  const [y, m] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m + plus, 0)).toISOString().slice(0, 10);
};
