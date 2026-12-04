// Puts this device's saved theme on the page before the first paint, so a dark device never shows
// a light frame. It is a classic script in <head> on purpose: a module runs after the page is
// parsed, which is too late. The CSP allows it because it comes from our own origin.
// Keep the key equal to THEME_STORAGE_KEY in src/theme.ts. A test runs this file against it.
(function () {
  try {
    if (localStorage.getItem('extracker-theme') !== 'dark') return;
    document.documentElement.classList.remove('ex-light');
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta) meta.setAttribute('content', 'dark');
  } catch (error) {
    // Storage can be blocked, and then reading it throws. The page stays light.
  }
})();
