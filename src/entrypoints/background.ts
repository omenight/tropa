import { prefStore, normaliseMode, migratePassthrough, type Pref } from '../lib/pref';
import { migrateMatchPatterns } from '../lib/migrate';
import { isFirefox } from '../lib/browser-detect';
import { Proxy } from '../engine/proxy';
import { Wellbeing } from '../engine/wellbeing';
import { Sync } from '../engine/sync';
import { Backup } from '../engine/backup';
// Side-effect imports: these register their event listeners (proxy.onRequest,
// webRequest.onAuthRequired, contextMenus.onClicked, commands.onCommand, tab
// listeners) synchronously at module load, which MV3 requires so the service
// worker wakes on those events. (menus loads transitively via proxy.ts.)
import '../engine/on-request';
import '../engine/authentication';
import '../engine/commands';

const AUTO_VERIFY_ALARM = 'tropa.autoVerify';

// Auto-verify is Firefox-only: it routes only the probe request through each
// proxy (proxy.onRequest), leaving real traffic untouched. Chrome would have to
// switch the global proxy.settings for every check, silently rerouting all
// traffic, so it stays manual there.
async function reconcileAutoVerify(pref: Pref) {
  if (!isFirefox || !browser.alarms) return;
  const minutes = pref.autoVerify || 0;
  const existing = await browser.alarms.get(AUTO_VERIFY_ALARM);
  if (minutes <= 0) {
    if (existing) await browser.alarms.clear(AUTO_VERIFY_ALARM);
  } else if (!existing || existing.periodInMinutes !== minutes) {
    // recreating with the same name replaces the schedule
    browser.alarms.create(AUTO_VERIFY_ALARM, { periodInMinutes: minutes });
  }
}

async function autoVerifyAll() {
  const pref = await prefStore.getValue();
  if (!pref.autoVerify) return;
  let changed = false;
  for (const proxy of pref.data) {
    if (!proxy.active || proxy.type === 'pac' || proxy.type === 'direct' || !proxy.hostname) continue;
    // Firefox probe: non-disruptive, one request routed through this proxy.
    const res = await Proxy.detectLocation(proxy);
    if (res.ok) {
      if (res.ip) proxy.ip = res.ip;
      if (res.cc) proxy.cc = res.cc;
      if (res.city) proxy.city = res.city;
      changed = true;
    }
  }
  if (changed) await prefStore.setValue(pref);
}

export default defineBackground(() => {
  const apply = (pref: Pref) => {
    pref.mode = normaliseMode(pref.mode);
    Proxy.set(pref);
    void Wellbeing.apply(pref); // always-on blocklist, independent of proxy mode
    void reconcileAutoVerify(pref);
    Sync.put(pref); // push local changes to storage.sync (no-op unless pref.sync)
  };

  browser.alarms?.onAlarm.addListener((alarm) => {
    if (alarm.name === AUTO_VERIFY_ALARM) void autoVerifyAll();
  });

  // Boot: reconcile storage.managed / storage.sync into local pref, apply, then
  // start listening for future sync changes. Sync.get may persist (firing the
  // watch below); the explicit apply() covers the common no-change case.
  (async () => {
    const pref = await prefStore.getValue();
    // Baseline the auto-backup state now so a plain browser start never triggers
    // a download - only genuine changes after boot do.
    Backup.seed(pref);
    await Sync.get(pref);
    // One-time migrations: fold legacy "match" patterns into regex, and convert
    // a space-separated passthrough into the one-per-line format.
    let migrated = migrateMatchPatterns(pref);
    if (migratePassthrough(pref)) migrated = true;
    if (migrated) await prefStore.setValue(pref);
    apply(pref);
    Sync.init(pref);
  })();

  // Re-apply on any pref change. The popup and options pages just write to
  // storage; the engine reacts here. Auto-backup is scheduled only on real
  // changes (not the boot apply above), so a plain start writes nothing.
  prefStore.watch((pref) => {
    if (pref) {
      apply(pref);
      Backup.schedule(pref);
    }
  });
});
