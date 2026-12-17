// Applies the saved theme before first paint to avoid a flash.
(() => {
  const saved = localStorage.getItem('theme');
  if (saved === 'dark' || saved === 'light') document.documentElement.dataset.theme = saved;
})();
