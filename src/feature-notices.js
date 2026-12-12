import { settings } from "./settings.js";

export function createFeatureNotices(store = settings) {
  // Several notices can share the same panel button.
  const pending = new WeakMap();
  return function register(key, ...dots) {
    let seen = store.get(key) === "1";
    for (const dot of dots) {
      if (!pending.has(dot)) pending.set(dot, new Set());
      const keys = pending.get(dot);
      if (!seen) keys.add(key);
      dot.hidden = keys.size === 0;
    }
    return function markSeen() {
      if (seen) return;
      seen = true;
      store.set(key, "1");
      for (const dot of dots) {
        const keys = pending.get(dot);
        keys.delete(key);
        dot.hidden = keys.size === 0;
      }
    };
  };
}

export const registerFeatureNotice = createFeatureNotices();
