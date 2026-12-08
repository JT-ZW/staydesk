(() => {
  let mode = 'system';
  try {
    const saved = localStorage.getItem('staydesk-theme');
    if (['light','dark','system'].includes(saved)) mode = saved;
  } catch {}
  document.documentElement.dataset.themeMode = mode;
  document.documentElement.dataset.theme = mode === 'dark' ||
    (mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches) ? 'dark' : 'light';
})();
