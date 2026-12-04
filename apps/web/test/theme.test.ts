import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { THEME_STORAGE_KEY, applyTheme, readTheme, saveTheme } from '../src/theme.ts';

const script = readFileSync(new URL('../public/theme.js', import.meta.url), 'utf8');

function fakePage(storage: { getItem: (key: string) => string | null }, withMeta = true) {
  const classes = new Set(['ex', 'ex-light']);
  const meta = { content: 'light', setAttribute(name: string, value: string) { if (name === 'content') this.content = value; } };
  const context = {
    localStorage: storage,
    document: {
      documentElement: { classList: { remove: (name: string) => classes.delete(name) } },
      querySelector: (selector: string) => (withMeta && selector === 'meta[name="color-scheme"]' ? meta : null),
    },
  };
  return { context, classes, meta };
}

const storageWith = (value: string | null) => ({ getItem: (key: string) => (key === THEME_STORAGE_KEY ? value : null) });

describe('public/theme.js', () => {
  it('makes the page dark when dark is stored under the key theme.ts uses', () => {
    const { context, classes, meta } = fakePage(storageWith('dark'));

    runInNewContext(script, context);

    expect(classes.has('ex-light')).toBe(false);
    expect(classes.has('ex')).toBe(true);
    expect(meta.content).toBe('dark');
  });

  it.each([['nothing', null], ['light', 'light'], ['another value', 'blue'], ['an empty string', '']])(
    'leaves the page light when %s is stored',
    (_label, value) => {
      const { context, classes, meta } = fakePage(storageWith(value));

      runInNewContext(script, context);

      expect(classes.has('ex-light')).toBe(true);
      expect(meta.content).toBe('light');
    },
  );

  it('still removes the light class when the page has no color-scheme meta', () => {
    const { context, classes } = fakePage(storageWith('dark'), false);

    runInNewContext(script, context);

    expect(classes.has('ex-light')).toBe(false);
  });

  it('throws nothing when storage cannot be read, and the page stays light', () => {
    const { context, classes } = fakePage({
      getItem: () => {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    expect(() => runInNewContext(script, context)).not.toThrow();
    expect(classes.has('ex-light')).toBe(true);
  });

  it('throws nothing when reading localStorage itself throws', () => {
    const { context } = fakePage(storageWith('dark'));
    Object.defineProperty(context, 'localStorage', {
      get() {
        throw new DOMException('blocked', 'SecurityError');
      },
    });

    expect(() => runInNewContext(script, context)).not.toThrow();
  });
});

describe('index.html', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');

  it('loads theme.js as a classic script, after the color-scheme meta it changes', () => {
    expect(html).toMatch(/<script src="\/theme\.js"><\/script>/);
    expect(html.indexOf('name="color-scheme"')).toBeLessThan(html.indexOf('/theme.js'));
    expect(html).not.toMatch(/<script[^>]*src="\/theme\.js"[^>]*type="module"/);
  });
});

describe('readTheme', () => {
  it('is dark only for the stored value dark', () => {
    expect(readTheme(storageWith('dark'))).toBe('dark');
    expect(readTheme(storageWith('light'))).toBe('light');
    expect(readTheme(storageWith('other'))).toBe('light');
    expect(readTheme(storageWith(null))).toBe('light');
  });

  it('is light when storage throws or does not exist', () => {
    expect(
      readTheme({
        getItem: () => {
          throw new Error('blocked');
        },
      }),
    ).toBe('light');
    // No window in Node, so the default storage is missing too.
    expect(readTheme()).toBe('light');
  });
});

describe('saveTheme', () => {
  it('stores the theme under the key', () => {
    const stored = new Map<string, string>();
    saveTheme('dark', { getItem: (key) => stored.get(key) ?? null, setItem: (key, value) => void stored.set(key, value) });

    expect(stored.get(THEME_STORAGE_KEY)).toBe('dark');
  });

  it('throws nothing when storage is full or blocked, or missing', () => {
    expect(() =>
      saveTheme('dark', {
        getItem: () => null,
        setItem: () => {
          throw new DOMException('full', 'QuotaExceededError');
        },
      }),
    ).not.toThrow();
    expect(() => saveTheme('dark')).not.toThrow();
  });
});

describe('applyTheme', () => {
  function fakeRoot() {
    const classes = new Set(['ex']);
    const meta = { content: 'light', setAttribute: (_name: string, value: string) => void (meta.content = value) };
    const root = {
      classList: { toggle: (token: string, force: boolean) => (force ? classes.add(token) : classes.delete(token)) },
      ownerDocument: { querySelector: (selector: string) => (selector === 'meta[name="color-scheme"]' ? meta : null) },
    };
    return { root, classes, meta };
  }

  it('sets and clears the light class, and the meta, both ways', () => {
    const { root, classes, meta } = fakeRoot();

    applyTheme('light', root);
    expect(classes.has('ex-light')).toBe(true);
    expect(meta.content).toBe('light');

    applyTheme('dark', root);
    expect(classes.has('ex-light')).toBe(false);
    expect(classes.has('ex')).toBe(true);
    expect(meta.content).toBe('dark');
  });

  it('works when the page has no meta', () => {
    const { root, classes } = fakeRoot();
    root.ownerDocument.querySelector = () => null;

    applyTheme('light', root);

    expect(classes.has('ex-light')).toBe(true);
  });
});
