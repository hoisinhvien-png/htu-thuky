// Chạy trước khi vẽ trang để không bị nháy sáng/tối.
window.applyTheme = (theme) => {
  const dark = theme === 'dark' || (theme === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.bsTheme = dark ? 'dark' : 'light';
  localStorage.setItem('theme', theme);
};
window.applyTheme(localStorage.getItem('theme') || 'light');
