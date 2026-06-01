// Toolbar indicator, split into two signals:
//
//   Icon  (global):  azure when a proxy mode is enabled, muted grey when Off.
//                    Set on every pref change, so it lights the moment you turn
//                    a proxy on - on every tab, no request needed.
//   Badge (per-tab): the exit country code (DE, US, ...) of the proxy handling
//                    the current site, or a 2-3 char name abbreviation when the
//                    country isn't known. Empty when this site goes direct.
//
// Firefox feeds the badge per request from on-request.ts (which knows the true
// effective proxy, including tab-/container-proxy pins). Chrome - and tab
// switches on both browsers - recompute the active tab from pref via
// evaluateSite().

import { Location } from './location';
import { evaluateSite } from '../lib/site-match';
import { prefStore, type Pref } from '../lib/pref';

// Only the fields the badge/title render. A stored ProxyEntry and on-request's
// ProxyLike both satisfy this.
interface Indicated {
  title: string;
  hostname: string;
  port: string;
  cc: string;
  city: string;
}

const AZURE = '#3c8bd0';
const WHITE = '#ffffff';

const iconPaths = (suffix: '' | '-off') => ({
  16: `icon/16${suffix}.png`,
  32: `icon/32${suffix}.png`,
  48: `icon/48${suffix}.png`,
  128: `icon/128${suffix}.png`,
});

export class Action {
  // Set from the setProxy message (prefers-color-scheme). Unused by the current
  // icon-based indicator, but kept so the proxy.ts message contract is intact.
  static dark = false;

  // Per-tab badge signature, so repeat calls (Firefox fires per request) skip
  // redundant browser.action churn.
  private static lastBadge = new Map<number, string>();

  static {
    browser.tabs.onRemoved.addListener((id) => this.lastBadge.delete(id));
    // Repaint the per-tab badge on tab switch / navigation (both browsers). The
    // icon is global, so it doesn't change here.
    browser.tabs.onActivated.addListener(({ tabId }) => void this.refreshById(tabId));
    browser.tabs.onUpdated.addListener((_id, info, tab) => {
      if (tab.active && (info.url || info.status === 'complete')) void this.refresh(tab);
    });
  }

  // Global toolbar icon: azure when a proxy mode is enabled, grey when Off.
  static setEnabled(mode: string): void {
    void browser.action.setIcon({ path: iconPaths(mode === 'off' ? '-off' : '') }).catch(() => {});
  }

  // Per-tab badge. `proxy` undefined = this site goes direct (clear the badge).
  static show(tabId: number | undefined, proxy?: Indicated): void {
    if (tabId === undefined || tabId < 0) return;

    const text = proxy ? this.badge(proxy) : '';
    const sig = proxy
      ? `${text}|${proxy.title}|${proxy.hostname}:${proxy.port}|${proxy.city}|${proxy.cc}`
      : '';
    if (this.lastBadge.get(tabId) === sig) return;
    this.lastBadge.set(tabId, sig);

    const title = proxy
      ? [proxy.title, [proxy.hostname, proxy.port].filter(Boolean).join(':'), proxy.city, Location.get(proxy.cc)]
          .filter(Boolean)
          .join('\n')
      : ''; // reset to the default_title ("Tropa")

    browser.action.setTitle({ title, tabId });
    browser.action.setBadgeText({ text, tabId });
    if (text) {
      browser.action.setBadgeBackgroundColor({ color: AZURE, tabId });
      // setBadgeTextColor: Firefox + Chrome 110+. Older Chrome auto-picks white
      // on the dark azure, so the optional-chain skip is harmless there.
      browser.action.setBadgeTextColor?.({ color: WHITE, tabId });
    }
  }

  // Short, legible badge: the exit country code, else a name abbreviation.
  private static badge(p: Indicated): string {
    if (p.cc) return p.cc.toUpperCase();
    const name = (p.title || p.hostname || '').replace(/[^a-z0-9]/gi, '');
    return name.slice(0, 3).toUpperCase();
  }

  // ---------- evaluateSite path (Chrome + tab switches + pref change) ----------

  static showFor(pref: Pref, tabId: number | undefined, url: string | undefined): void {
    if (tabId === undefined || tabId < 0) return;
    // Only http(s)/ftp/ws schemes are proxyable; treat anything else as direct.
    if (!url || !/^(https?|ftp|wss?):/i.test(url)) {
      this.show(tabId, undefined);
      return;
    }
    const s = evaluateSite(pref, url);
    this.show(tabId, s.kind === 'single' || s.kind === 'matched' ? s.proxy : undefined);
  }

  private static async refresh(tab: Browser.tabs.Tab): Promise<void> {
    const pref = await prefStore.getValue();
    this.showFor(pref, tab.id, tab.url);
  }

  private static async refreshById(tabId: number): Promise<void> {
    const tab = await browser.tabs.get(tabId).catch(() => null);
    if (tab) await this.refresh(tab);
  }

  // After a pref change: relight the global icon for the new mode, then redraw
  // the active tab(s) badge. Called from proxy.ts on every apply.
  static async refreshActive(pref: Pref): Promise<void> {
    this.setEnabled(pref.mode);
    this.lastBadge.clear();
    const tabs = await browser.tabs.query({ active: true });
    for (const t of tabs) this.showFor(pref, t.id, t.url);
  }
}
