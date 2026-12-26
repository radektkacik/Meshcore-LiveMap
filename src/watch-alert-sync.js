function sortedKeys(keys) {
  return [...(keys || [])].map((key) => String(key || "").toUpperCase()).filter(Boolean).sort();
}

function keySignature(keys) {
  return sortedKeys(keys).join(",");
}

export function createWatchAlertSync({
  getJson,
  postJson,
  getKeys,
  onChange = () => {},
  onError = () => {},
}) {
  let admin = false;
  let enabled = false;
  let initialized = false;
  let localChanged = false;
  let serverKeys = [];
  let syncedSignature = "";
  let chain = Promise.resolve(false);

  function snapshot() {
    return {
      admin,
      enabled,
      initialized,
      localChanged,
      keys: sortedKeys(getKeys()),
      serverKeys: initialized ? [...serverKeys] : [],
    };
  }

  function emit() {
    onChange(snapshot());
  }

  async function push() {
    if (!admin) return false;
    const keys = sortedKeys(getKeys());
    const signature = keys.join(",");
    if ((initialized || !signature) && signature === syncedSignature) {
      localChanged = false;
      return true;
    }
    const data = await postJson("/api/watch-alerts", { keys });
    if (data?.ok === false) throw new Error(data.error || "Synchronizace hlídaných nodů selhala.");
    syncedSignature = signature;
    serverKeys = keys;
    initialized = true;
    localChanged = false;
    enabled = data?.enabled === true;
    emit();
    return true;
  }

  function scheduleSync() {
    if (!admin) return Promise.resolve(false);
    chain = chain.catch(() => false).then(async () => {
      try {
        return await push();
      } catch (error) {
        onError(error);
        if (error?.status === 401 || error?.status === 403) {
          admin = false;
          emit();
        }
        return false;
      }
    });
    return chain;
  }

  async function init() {
    try {
      const status = await getJson("/api/watch-alerts");
      admin = status?.admin === true;
      enabled = status?.enabled === true;
      initialized = status?.initialized === true;
      const remoteKeys = Array.isArray(status?.keys) ? sortedKeys(status.keys) : [];
      serverKeys = admin && initialized ? remoteKeys : [];
      syncedSignature = admin && initialized ? keySignature(remoteKeys) : "";
      emit();
      if (admin && ((!initialized && sortedKeys(getKeys()).length > 0) || localChanged)) {
        return scheduleSync();
      }
      return false;
    } catch (error) {
      admin = false;
      enabled = false;
      initialized = false;
      serverKeys = [];
      syncedSignature = "";
      onError(error);
      emit();
      return false;
    }
  }

  function noteLocalChange() {
    localChanged = true;
    return admin ? scheduleSync() : Promise.resolve(false);
  }

  return {
    init,
    isAdmin: () => admin,
    isEnabled: () => enabled,
    noteLocalChange,
    scheduleSync,
  };
}
