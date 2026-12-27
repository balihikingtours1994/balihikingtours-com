(function () {
  try {
    var settingsEl = document.getElementById('initial-settings');
    if (settingsEl && settingsEl.textContent) {
      window.__INITIAL_SETTINGS__ = JSON.parse(settingsEl.textContent);
    }
  } catch (e) {}

  try {
    var preloadedEl = document.getElementById('preloaded-data');
    if (preloadedEl && preloadedEl.textContent) {
      window.__PRELOADED_DATA__ = JSON.parse(preloadedEl.textContent);
    }
  } catch (e) {}

  try {
    if (document.getElementById('ssr-theme-vars')) return;
    var raw = localStorage.getItem('balitrava_settings_cache_v3');
    if (!raw) return;
    var s = JSON.parse(raw);
    var r = document.documentElement.style;
    if (s.backgroundColor) {
      r.setProperty('--background', s.backgroundColor);
      r.setProperty('--theme-bg', s.backgroundColor);
    }
    if (s.surfaceColor) {
      r.setProperty('--surface', s.surfaceColor);
      r.setProperty('--theme-surface', s.surfaceColor);
    }
    if (s.primaryColor) {
      r.setProperty('--primary-color', s.primaryColor);
      r.setProperty('--theme-primary', s.primaryColor);
    }
    if (s.secondaryColor) {
      r.setProperty('--secondary-color', s.secondaryColor);
      r.setProperty('--theme-secondary', s.secondaryColor);
    }
    if (s.textColor) {
      r.setProperty('--ink-color', s.textColor);
      r.setProperty('--theme-ink', s.textColor);
    }
    if (
      s.siteName &&
      s.siteName !== 'Your Tour Site' &&
      document.title === 'Curated Private Tours & Local Experiences'
    ) {
      document.title = s.siteName;
    }
  } catch (e) {}
})();
