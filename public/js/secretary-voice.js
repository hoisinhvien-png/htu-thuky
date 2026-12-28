// Nói thành chữ bằng tính năng có sẵn của trình duyệt. Trình duyệt tự gửi âm thanh tới dịch vụ
// nhận giọng nói của hãng làm ra nó; máy chủ của ứng dụng chỉ nhận phần chữ.
const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
export const voiceSupported = Boolean(Recognition);

const QUIET = 12_000; // Im lặng quá lâu thì tự dừng.
const ERRORS = {
  'not-allowed': 'Trình duyệt đang chặn micro. Bấm biểu tượng cạnh địa chỉ trang, cho phép Micro rồi thử lại.',
  'service-not-allowed': 'Trình duyệt này không cho dùng nhận giọng nói. Hãy thử Chrome, hoặc gõ chữ.',
  'audio-capture': 'Không tìm thấy micro. Hãy kiểm tra micro của máy.',
  network: 'Không kết nối được dịch vụ nhận giọng nói. Hãy kiểm tra mạng, hoặc gõ chữ.',
  'language-not-supported': 'Trình duyệt này chưa nhận được tiếng Việt. Hãy thử Chrome, hoặc gõ chữ.',
};

// ontext(chữ, đang nói dở) được gọi liên tục; onend(chữ, lỗi) được gọi đúng một lần khi dừng.
// alive() cho biết màn hình còn mở hay không, để tắt micro ngay khi người dùng rời đi.
export function listen({ ontext, onend, alive }) {
  // Chrome trên Android lặp lại chữ ở chế độ nghe liên tục, nên ở đó nghe từng câu rồi mở lại.
  const continuous = !/Android/i.test(navigator.userAgent);
  const parts = [];
  let current = [];
  let recognition;
  let stopping = false;
  let finished = false;
  let failure = '';
  let heard = Date.now();

  const said = () => [...parts, ...current].map((s) => s.trim()).filter(Boolean).join(', ');
  const finish = () => {
    if (finished) return;
    finished = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', hidden);
    onend(said(), failure);
  };
  const stop = () => {
    if (stopping) return;
    stopping = true;
    try { recognition.stop(); } catch { /* Đã dừng sẵn. */ }
    setTimeout(finish, 2500); // Phòng khi trình duyệt không báo đã dừng.
  };
  const cancel = () => {
    stopping = true;
    finished = true;
    clearInterval(timer);
    document.removeEventListener('visibilitychange', hidden);
    try { recognition.abort(); } catch { /* Đã dừng sẵn. */ }
  };
  const hidden = () => { if (document.hidden) stop(); };
  const timer = setInterval(() => {
    if (!alive()) cancel();
    else if (Date.now() - heard > QUIET) stop();
  }, 500);
  document.addEventListener('visibilitychange', hidden);

  const start = () => {
    recognition = new Recognition();
    recognition.lang = 'vi-VN';
    recognition.interimResults = true;
    recognition.continuous = continuous;
    recognition.onresult = (event) => {
      if (finished) return;
      heard = Date.now();
      const results = [...event.results];
      current = results.filter((r) => r.isFinal).map((r) => r[0].transcript);
      ontext(said(), results.filter((r) => !r.isFinal).map((r) => r[0].transcript).join(' ').trim());
      window.dispatchEvent(new Event('pointermove')); // Đang nói cũng là đang dùng: không tự đăng xuất giữa chừng.
    };
    recognition.onerror = (event) => {
      if (['no-speech', 'aborted'].includes(event.error)) return;
      failure = ERRORS[event.error] ?? 'Không nhận được giọng nói. Hãy thử lại, hoặc gõ chữ.';
      stopping = true;
    };
    recognition.onend = () => {
      parts.push(...current);
      current = [];
      if (stopping || finished) { finish(); return; }
      try { start(); } catch { finish(); }
    };
    recognition.start();
  };
  start();
  return { stop };
}
