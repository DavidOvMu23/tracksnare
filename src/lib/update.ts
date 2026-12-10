/**
 * A new version published while the tab was open: the page keeps running the old code (and
 * loads old pieces of it) until reloaded. Every few minutes, and when the tab comes back, the
 * page asks for index.html; if its script changed, the next page change (a link inside the app)
 * reloads it, so nobody keeps using an old version without knowing it.
 */
const SCRIPT = /\/assets\/index-[\w-]+\.js/;
const running = document.querySelector<HTMLScriptElement>('script[type="module"][src*="/assets/index-"]')?.src.match(SCRIPT)?.[0];
let stale = false;

async function check() {
  if (!running || stale) return;
  try {
    const html = await (await fetch('/', { cache: 'no-store' })).text();
    const live = html.match(SCRIPT)?.[0];
    if (live && live !== running) stale = true;
  } catch {
    // Offline: checked again later.
  }
}

// Only in the built site (the dev server has no hashed script).
if (running) {
  setInterval(check, 5 * 60 * 1000);
  document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && void check());
  window.addEventListener('hashchange', () => stale && location.reload());
}
