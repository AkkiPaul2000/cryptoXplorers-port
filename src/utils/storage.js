// localStorage wrappers: private mode or blocked storage must never break the page.
export function readStored(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function writeStored(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // storage blocked: preferences just won't persist
  }
}

// Renames every key that starts with `from` so it starts with `to`. Each value is written before its
// old key goes, so a failure part-way leaves the rest under their old names for the next call.
export function moveStored(from, to) {
  try {
    Object.keys(localStorage)
      .filter((key) => key.startsWith(from))
      .forEach((key) => {
        localStorage.setItem(to + key.slice(from.length), localStorage.getItem(key));
        localStorage.removeItem(key);
      });
  } catch {
    // storage blocked: nothing to move
  }
}
