// Tropa preference schema + typed storage.
//
// Storage shape is byte-compatible with FoxyProxy v9 JSON exports so users can
// import their existing settings without conversion. See legacy/content/app.js
// and legacy/content/schema.json for the original.
//
// Differences from FoxyProxy v9:
//   - 'disable' and 'direct' modes are functionally identical (both produce
//     proxy.settings = 'system' on Chrome, proxy.settings.clear() on Firefox).
//     Collapsed into a single 'off' mode here. Imported FP prefs are normalised
//     at load time.
//   - `theme` is preserved in the shape for import compat but unused - the new
//     UI uses CSS variables, not the legacy theme strings.
//   - `data[].color` is preserved for the same reason but unused.

import { storage } from '#imports';

// ---------- Domain types ----------

export type Mode =
  | 'pattern'
  | 'off'
  | string; // also: '<host>:<port>' for single proxy, '<url>' for PAC URL

export type ProxyType =
  | 'http'
  | 'https'
  | 'socks4'
  | 'socks5'
  | 'quic'
  | 'pac'
  | 'direct';

export type PatternType = 'wildcard' | 'match' | 'regex';
export type PatternBucket = 'include' | 'exclude' | 'tabProxy';

export interface Pattern {
  type: PatternType;
  title: string;
  pattern: string;
  active: boolean;
}

export interface ProxyEntry {
  active: boolean;
  title: string;
  type: ProxyType;
  hostname: string;
  port: string;
  username: string;
  password: string;
  cc: string;       // ISO 3166-1 alpha-2 country code, or '' (auto-detected)
  city: string;     // auto-detected
  ip: string;       // detected exit IP (what traffic appears to come from); '' until detected
  color: string;    // preserved for FP import compat; unused in UI
  pac: string;      // PAC URL when type === 'pac'
  pacString: string; // locally-cached PAC script when 'store locally' is on
  proxyDNS: boolean; // SOCKS only, Firefox only
  include: Pattern[];
  exclude: Pattern[];
  tabProxy: Pattern[]; // Firefox only
}

export interface Pref {
  mode: Mode;
  sync: boolean;
  autoBackup: boolean;
  passthrough: string;       // global passthrough - whitespace/comma/semicolon separated
  theme: string;             // unused; preserved for FP import compat
  container: Record<string, string>;
  commands: Record<string, string>; // keyboard shortcut -> hostname:port
  data: ProxyEntry[];
  managed?: boolean;          // true when storage.managed is in control
  ipProvider?: string;        // preferred geo provider for Detect (see lib/geo-providers); tried first
  autoVerify?: number;        // Firefox only: auto-verify every N minutes (0 / undefined = off)
  proxyDNS?: boolean;         // Firefox only: default proxyDNS for newly added SOCKS proxies (default true)
  showExitIp?: boolean;       // popup: show detected exit IP (default/undefined = true) vs host:port
  popupSiteCard?: boolean;    // popup: show the "this site" card (default/undefined = true)
  localSites?: string;        // extra passthrough for "your country's sites" (e.g. *.ru), merged in
  wellbeing?: WellbeingConfig; // always-on blocklist (declarativeNetRequest), independent of mode
  appearance?: AppearanceConfig; // theme / accent / font (see lib/appearance.ts)
}

/**
 * Appearance: theme and UI font. Applied to documentElement by lib/appearance.ts.
 * `theme` 'system' follows the OS (prefers-color-scheme); 'light' / 'dark' force
 * it. `font` swaps --app-font. The accent is fixed (azure) and not user-editable.
 */
export type ThemeChoice = 'system' | 'light' | 'dark';
export type FontChoice = 'mono' | 'system' | 'system-mono';

export interface AppearanceConfig {
  theme: ThemeChoice;
  font: FontChoice;
}

export function defaultAppearance(): AppearanceConfig {
  // Out of the box: follow the OS theme, bundled JetBrains Mono.
  return { theme: 'system', font: 'mono' };
}

/**
 * Wellbeing: an always-on blocklist enforced via declarativeNetRequest,
 * independent of the active proxy mode (it bites even when the proxy is Off).
 * Matching sites are either blocked outright or redirected to a fixed URL.
 * Edits that weaken it are gated behind a breathing cooldown in the UI.
 */
export interface WellbeingConfig {
  enabled: boolean;
  action: 'block' | 'redirect';
  redirectUrl: string;
  patterns: string[]; // host/wildcard entries, e.g. 'reddit.com', '*.youtube.com'
}

export function defaultWellbeing(): WellbeingConfig {
  return { enabled: false, action: 'block', redirectUrl: '', patterns: [] };
}

/**
 * The active passthrough patterns for matching. `pref.passthrough` is now a
 * one-entry-per-line list where a leading `#` disables a line; this drops the
 * disabled/blank lines and appends the local-sites field, returning a plain
 * separator string the engine's Pattern.getPassthrough can split.
 */
export function activePassthrough(pref: Pref): string {
  const lines = (pref.passthrough ?? '')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  // localSites holds bare domains (e.g. "ru"); expand to "*.ru" for matching.
  const local = (pref.localSites ?? '')
    .split(/[\s,;]+/)
    .filter(Boolean)
    .map((d) => '*.' + d.replace(/^\*?\.?/, ''));
  return [...lines, ...local].join(' ');
}

/**
 * One-time: convert a legacy space/comma/semicolon-separated passthrough into
 * the one-per-line format. Returns true if it changed (so the caller persists).
 */
export function migratePassthrough(pref: Pref): boolean {
  const p = pref.passthrough;
  if (p && !p.includes('\n') && !p.trim().startsWith('#') && /[\s,;]/.test(p.trim())) {
    pref.passthrough = p.split(/[\s,;]+/).filter(Boolean).join('\n');
    return true;
  }
  return false;
}

/** Result of the Detect-location flow (proxy.ts detectLocation). Discriminated
 * so the UI shows a real reason on failure instead of a generic message. */
export type DetectResult =
  | { ok: true; ip: string; cc: string; city: string; ms?: number }
  | { ok: false; reason: string };

// ---------- Defaults ----------

export const defaultPref: Pref = {
  mode: 'off',
  sync: false,
  autoBackup: false,
  passthrough: '<local>', // bypass single-label/intranet hosts (localhost, router) by default
  theme: '',
  container: {},
  commands: {},
  data: [],
};

export function newProxy(): ProxyEntry {
  return {
    active: true,
    title: '',
    type: 'http',
    hostname: '',
    port: '',
    username: '',
    password: '',
    cc: '',
    city: '',
    ip: '',
    color: '',
    pac: '',
    pacString: '',
    proxyDNS: true,
    include: [],
    exclude: [],
    tabProxy: [],
  };
}

/** Human-readable label for a proxy. Single source of truth so the card
 * summary, the popup, and undo toasts all show the same name. */
export function proxyLabel(p: ProxyEntry): string {
  const hasServer = p.hostname || p.port;
  const id = p.type === 'pac' ? p.pac : hasServer ? `${p.hostname}:${p.port}` : '';
  return p.title || p.hostname || id || 'New proxy';
}

// ---------- Mode helpers ----------

/** True when mode encodes a single fixed proxy (host:port[:extra]). */
export function isSingleProxyMode(mode: Mode): boolean {
  return /:\d+/.test(mode) && !mode.includes('://');
}

/** True when mode is a PAC URL. */
export function isPacMode(mode: Mode): boolean {
  return mode.includes('://') && !/:\d+$/.test(mode);
}

/** Normalise legacy FoxyProxy mode values to Tropa's vocabulary. */
export function normaliseMode(mode: string | undefined): Mode {
  if (!mode || mode === 'disable' || mode === 'direct') return 'off';
  return mode;
}

// ---------- Sync property allowlist ----------

/**
 * Keys synced via browser.storage.sync. `mode` and `sync` are intentionally
 * local-only so each browser instance can have its own active mode. `data` is
 * synced under a special scheme (object-spread) to dodge the 8KB per-item quota.
 */
export const syncProperties = [
  'autoBackup',
  'passthrough',
  'theme',
  'container',
  'commands',
] as const satisfies readonly (keyof Pref)[];

// ---------- Typed storage items ----------

/**
 * Reactive, typed accessor for the main pref object in local storage.
 * Use prefStore.getValue() / .setValue() / .watch().
 */
export const prefStore = storage.defineItem<Pref>('local:pref', {
  fallback: defaultPref,
});

/**
 * Tab-proxy state mirrored to session storage so it survives MV3 SW unloads.
 * Keys are tab IDs (as strings).
 */
export const tabProxyStore = storage.defineItem<Record<number, ProxyEntry>>(
  'session:tabProxy',
  { fallback: {} },
);
