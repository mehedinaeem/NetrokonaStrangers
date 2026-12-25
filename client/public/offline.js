'use strict';
(() => {
  const read = (key) => {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  };
  const save = (key, value) => {
    try {
      localStorage.setItem(key, value);
    } catch {
      /* Optional preference. */
    }
  };
  let language = read('language') === 'en' ? 'en' : 'bn';
  let dark = read('theme') === 'dark';
  const render = () => {
    document.documentElement.lang = language;
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    document.querySelectorAll('[data-en]').forEach((element) => {
      element.textContent = element.dataset[language];
    });
    const theme = document.getElementById('theme');
    theme.textContent = dark ? '☀' : '◐';
    theme.setAttribute(
      'aria-label',
      language === 'bn'
        ? dark
          ? 'হালকা থিম'
          : 'গাঢ় থিম'
        : dark
          ? 'Use light theme'
          : 'Use dark theme',
    );
    document.getElementById('connection').textContent =
      language === 'bn'
        ? navigator.onLine
          ? 'সংযোগ ফিরলে আবার চেষ্টা করুন।'
          : 'আপনি এখন অফলাইনে আছেন।'
        : navigator.onLine
          ? 'Try again when the connection or service is available.'
          : 'You are currently offline.';
  };
  document.getElementById('language').addEventListener('click', () => {
    language = language === 'en' ? 'bn' : 'en';
    save('language', language);
    render();
  });
  document.getElementById('theme').addEventListener('click', () => {
    dark = !dark;
    save('theme', dark ? 'dark' : 'light');
    render();
  });
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  render();
})();
