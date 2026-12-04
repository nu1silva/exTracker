// The theme belongs to the device, not to the user: it lives in localStorage, and public/theme.js
// applies it before the first paint. Light is the default.

export type Theme = 'light' | 'dark';

/** Also written in public/theme.js, which cannot import it. A test ties the two together. */
export const THEME_STORAGE_KEY = 'extracker-theme';

type ThemeStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** Anything but `dark`, including nothing stored, is light. */
export function readTheme(storage: Pick<Storage, 'getItem'> | undefined = safeStorage()): Theme {
  try {
    return storage?.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light';
  } catch {
    return 'light';
  }
}

/** Storage can be blocked or full. The theme then still applies, and lasts until the next load. */
export function saveTheme(theme: Theme, storage: ThemeStorage | undefined = safeStorage()): void {
  try {
    storage?.setItem(THEME_STORAGE_KEY, theme);
  } catch {
    // Not worth an error: nothing else depends on it.
  }
}

interface ThemeRoot {
  classList: { toggle(token: string, force: boolean): unknown };
  ownerDocument: { querySelector(selectors: string): { setAttribute(name: string, value: string): void } | null };
}

/** `.ex` alone is dark and `.ex.ex-light` is light (theme.css). The meta keeps built-in controls in step. */
export function applyTheme(theme: Theme, root: ThemeRoot = document.documentElement): void {
  root.classList.toggle('ex-light', theme === 'light');
  root.ownerDocument.querySelector('meta[name="color-scheme"]')?.setAttribute('content', theme);
}

// Reading `window.localStorage` itself throws when storage is blocked.
function safeStorage(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}
