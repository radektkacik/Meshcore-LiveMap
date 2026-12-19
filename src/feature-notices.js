import { settings } from "./settings.js";

export function createFeatureNotices(store = settings) {
  // Several notices can share the same panel button.
  const pending = new WeakMap();
  // One notice key can be registered for dynamically rendered controls.
  const notices = new Map();

  function noticeFor(key) {
    let notice = notices.get(key);
    if (!notice) {
      notice = { seen: store.get(key) === "1", dots: new Set() };
      notices.set(key, notice);
    }
    return notice;
  }

  return function register(key, ...dots) {
    const notice = noticeFor(key);
    for (const dot of notice.dots) {
      if (dot?.isConnected === false) notice.dots.delete(dot);
    }
    for (const dot of dots) {
      if (!pending.has(dot)) pending.set(dot, new Set());
      const keys = pending.get(dot);
      if (notice.seen) {
        keys.delete(key);
      } else {
        keys.add(key);
        notice.dots.add(dot);
      }
      dot.hidden = keys.size === 0;
    }
    return function markSeen() {
      if (notice.seen) return;
      notice.seen = true;
      store.set(key, "1");
      for (const dot of notice.dots) {
        const keys = pending.get(dot);
        keys?.delete(key);
        dot.hidden = !keys || keys.size === 0;
      }
      notice.dots.clear();
    };
  };
}

export const registerFeatureNotice = createFeatureNotices();
