// storage.managed (enterprise policy) + storage.sync reconciliation.
//
// Ported from legacy/content/sync.js (read side) and legacy/content/options.js
// Options.sync (write side). Changes from legacy:
//   - Single-key storage: reads/writes the whole Pref via prefStore, not the
//     legacy per-field storage.local layout.
//   - The FoxyProxy v3-7 "old data" migration branches are dropped (migrate.js
//     is gone; Tropa only accepts FP v9 JSON import, same shape).
//   - The write side runs reactively (background pref watch) instead of on an
//     options "save", so it diff-guards + debounces to avoid quota churn and
//     echo loops with the read side.
//
// data is stored in storage.sync object-spread (one proxy per key) to dodge the
// 8KB-per-item sync quota; it is reassembled here by filtering for `hostname`.

import { prefStore, defaultPref, syncProperties, type Pref, type ProxyEntry } from '../lib/pref';

function equal(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

export class Sync {
  // Register the sync listener (skipped under enterprise policy).
  static init(pref: Pref): void {
    if (pref.managed) return;
    browser.storage.sync.onChanged.addListener(() => this.onChanged());
  }

  static async onChanged(): Promise<void> {
    const pref = await prefStore.getValue();
    await this.getSync(pref);
  }

  // Boot-time reconciliation: managed first, then sync.
  static async get(pref: Pref): Promise<void> {
    await this.getManaged(pref);
    await this.getSync(pref);
  }

  // https://bugzilla.mozilla.org/show_bug.cgi?id=1868153
  // Firefox storage.managed returns undefined when nothing is configured;
  // Chrome rejects when no policy is present -> catch either way.
  static async getManaged(pref: Pref): Promise<void> {
    const result = (await browser.storage.managed.get().catch(() => undefined)) as
      | Record<string, unknown>
      | undefined;

    if (!result || !Array.isArray(result.data) || !result.data[0]) {
      // no managed policy: clear a stale managed flag if present
      if (pref.managed) {
        delete pref.managed;
        await prefStore.setValue(pref);
      }
      return;
    }

    // revert to defaults, then overlay managed values onto known keys
    Object.assign(pref, structuredClone(defaultPref));
    const target = pref as unknown as Record<string, unknown>;
    for (const key of Object.keys(result)) {
      if (Object.hasOwn(pref, key)) target[key] = result[key];
    }
    pref.managed = true; // consumed by options/popup to lock the UI
    pref.sync = false; // no sync under managed policy
    await prefStore.setValue(pref);
  }

  static async getSync(pref: Pref): Promise<void> {
    if (!pref.sync || pref.managed) return;

    const syncPref = await browser.storage.sync.get();

    // reassemble the proxy array (object-spread keys each carry a hostname)
    const data = Object.values(syncPref).filter(
      (i): i is ProxyEntry => !!i && typeof i === 'object' && Object.hasOwn(i, 'hostname'),
    );

    let changed = false;
    if (data[0] && !equal(pref.data, data)) {
      pref.data = data;
      changed = true;
    }

    const target = pref as unknown as Record<string, unknown>;
    for (const key of syncProperties) {
      if (Object.hasOwn(syncPref, key)) {
        target[key] = syncPref[key];
        changed = true;
      }
    }

    if (changed) await prefStore.setValue(pref);
  }

  // ---------- write side ----------

  private static timer?: ReturnType<typeof setTimeout>;
  private static pending: Pref | null = null;

  // Push local changes up to storage.sync. Called from the background pref watch
  // on every change, so it coalesces bursts (debounced ~1s) and the actual write
  // (flush) only touches keys that changed - identical writes cost quota and can
  // echo back through onChanged -> getSync.
  static put(pref: Pref): void {
    if (!pref.sync || pref.managed) return;
    this.pending = pref;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), 1000);
  }

  private static async flush(): Promise<void> {
    const pref = this.pending;
    this.pending = null;
    if (!pref || !pref.sync || pref.managed) return;

    let current: Record<string, unknown>;
    try {
      current = await browser.storage.sync.get();
    } catch {
      return; // can't read sync right now; a later change reschedules
    }

    // Desired sync image: proxies object-spread to numeric keys (dodging the
    // 8KB-per-item quota) plus the allowlisted scalar properties.
    const desired: Record<string, unknown> = { ...pref.data };
    const src = pref as unknown as Record<string, unknown>;
    for (const key of syncProperties) desired[key] = src[key];

    // Only write keys whose value actually changed.
    const changed: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(desired)) {
      if (!equal(current[k], v)) changed[k] = v;
    }

    // Stale proxy slots: numeric keys at or past the current proxy count, left
    // behind when the list shrinks. Without pruning, getSync would resurrect them
    // (it reassembles data from every object key carrying a hostname).
    const stale = Object.keys(current).filter(
      (k) => /^\d+$/.test(k) && Number(k) >= pref.data.length,
    );

    if (!Object.keys(changed).length && !stale.length) return;

    try {
      if (Object.keys(changed).length) await browser.storage.sync.set(changed);
      if (stale.length) await browser.storage.sync.remove(stale);
    } catch (e) {
      // Quota or transport error: turn sync off so we stop hammering it. The
      // user can re-enable from the Data panel once the cause is resolved.
      console.warn('[Tropa] sync write failed:', (e as Error).message);
      pref.sync = false;
      await prefStore.setValue(pref);
    }
  }
}
