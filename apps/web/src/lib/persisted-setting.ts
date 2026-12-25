import { readSetting, writeSetting } from "./db";

const SYNC_CHANNEL = "takeflow-settings";

export type PersistedSetting<T> = {
  get: () => T;
  set: (next: T) => Promise<boolean>;
  hydrate: () => Promise<void>;
};

let syncChannel: BroadcastChannel | null = null;
const syncListeners = new Map<string, () => void>();

function getSyncChannel() {
  if (typeof BroadcastChannel === "undefined") return null;
  if (!syncChannel) {
    syncChannel = new BroadcastChannel(SYNC_CHANNEL);
    syncChannel.onmessage = (event: MessageEvent<string>) => syncListeners.get(event.data)?.();
  }
  return syncChannel;
}

function readLegacy(legacyKey: string) {
  const raw = window.localStorage.getItem(legacyKey);
  if (!raw) return undefined;
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * A setting kept in memory for synchronous reads and persisted to IndexedDB.
 * `hydrate` must run before the UI reads it; until then `get` returns the defaults.
 */
export function persistedSetting<T>(options: {
  key: string;
  legacyKey: string;
  changedEvent: string;
  normalize: (raw: unknown) => T;
}): PersistedSetting<T> {
  let value = options.normalize(undefined);
  let hydration: Promise<void> | null = null;

  const announce = () => window.dispatchEvent(new Event(options.changedEvent));

  const reload = async () => {
    value = options.normalize(await readSetting(options.key));
    announce();
  };

  return {
    get: () => value,
    set(next) {
      value = next;
      announce();
      return writeSetting(options.key, next).then(() => {
        getSyncChannel()?.postMessage(options.key);
        return true;
      }).catch(() => {
        window.dispatchEvent(new Event("takeflow:save-error"));
        return false;
      });
    },
    hydrate() {
      if (typeof window === "undefined") return Promise.resolve();
      hydration ??= (async () => {
        let raw = await readSetting(options.key);
        if (raw === undefined) {
          raw = readLegacy(options.legacyKey);
          if (raw !== undefined) {
            await writeSetting(options.key, raw);
            window.localStorage.removeItem(options.legacyKey);
          }
        }
        value = options.normalize(raw);
        getSyncChannel();
        syncListeners.set(options.key, () => void reload());
        announce();
      })().catch((error) => {
        hydration = null;
        throw error;
      });
      return hydration;
    },
  };
}
