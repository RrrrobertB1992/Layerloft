/**
 * A `Storage` that keeps everything in memory, so nothing outlives the page.
 * The demo uses it in place of the browser's storage: every choice works while
 * the page is open, and reloading starts over with the defaults.
 */
export function createMemoryStorage(): Storage {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    clear: () => items.clear(),
    getItem: (key) => items.get(String(key)) ?? null,
    key: (index) => [...items.keys()][index] ?? null,
    removeItem: (key) => {
      items.delete(String(key));
    },
    setItem: (key, value) => {
      items.set(String(key), String(value));
    },
  };
}

/** Puts memory-only storage in place of `localStorage` and `sessionStorage` in this page. */
export function keepStorageInMemory(target: Window = window): void {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(target, name, {
      value: createMemoryStorage(),
      configurable: true,
      writable: false,
    });
  }
}
