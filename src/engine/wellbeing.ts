// Wellbeing: an always-on blocklist, enforced declaratively so it keeps working
// while the service worker is asleep (unlike proxy.onRequest, which needs the
// 25s heartbeat). Matching requests are blocked or redirected to a fixed URL.
//
// declarativeNetRequest does its own URL matching, so this does NOT reuse
// pattern.js - user entries are translated to DNR urlFilters here.

import type { Pref, WellbeingConfig } from '../lib/pref';

// Block whole pages (and embedded frames); leave sub-resources alone - this is a
// self-control / site blocker, not an ad blocker.
const RESOURCE_TYPES = ['main_frame', 'sub_frame'] as const;

/**
 * Translate a user entry into a DNR urlFilter. A plain hostname (or `*.host`)
 * is anchored with `||host^`, which matches the domain and all its subdomains;
 * anything with a path or an embedded `*` is passed through as a raw urlFilter.
 * Returns null for an empty entry.
 */
function toUrlFilter(entry: string): string | null {
  let s = entry.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  if (!s) return null;
  if (s.startsWith('*.')) s = s.slice(2);
  if (/^[a-z0-9.-]+$/.test(s)) return `||${s}^`;
  return s;
}

function isHttpUrl(u: string): boolean {
  try {
    return /^https?:$/.test(new URL(u).protocol);
  } catch {
    return false;
  }
}

export function hostOf(u: string): string {
  try {
    return new URL(u).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/** The bare host an entry targets (scheme, leading `*.`, port, and path stripped). */
export function entryHost(entry: string): string {
  let s = entry.trim().toLowerCase().replace(/^[a-z][a-z0-9+.-]*:\/\//, '');
  if (s.startsWith('*.')) s = s.slice(2);
  return s.split('/')[0]!.split(':')[0]!.replace(/\^.*$/, '');
}

/** True if a block entry would catch `host` (exact host or a subdomain of it). */
export function blocksHost(entry: string, host: string): boolean {
  const h = entryHost(entry);
  if (!h || !host) return false;
  return host === h || host.endsWith('.' + h);
}

export const Wellbeing = {
  /** Rebuild the dynamic rule set from pref. Safe to call on every pref change. */
  async apply(pref: Pref): Promise<void> {
    // Firefox-Chromium shared API, but guard for older engines / Android gaps.
    const dnr = browser.declarativeNetRequest;
    if (!dnr?.updateDynamicRules) return;

    const current = await dnr.getDynamicRules();
    const removeRuleIds = current.map((r) => r.id);
    const addRules = pref.wellbeing?.enabled ? this.buildRules(pref.wellbeing) : [];
    await dnr.updateDynamicRules({ removeRuleIds, addRules });
  },

  buildRules(cfg: WellbeingConfig): Browser.declarativeNetRequest.Rule[] {
    const url = cfg.action === 'redirect' ? cfg.redirectUrl.trim() : '';
    const useRedirect = cfg.action === 'redirect' && isHttpUrl(url);
    const redirectHost = useRedirect ? hostOf(url) : '';
    const action: Browser.declarativeNetRequest.RuleAction = useRedirect
      ? { type: 'redirect', redirect: { url } }
      : { type: 'block' };

    const rules: Browser.declarativeNetRequest.Rule[] = [];
    let id = 1;
    for (const entry of cfg.patterns) {
      const urlFilter = toUrlFilter(entry);
      if (!urlFilter) continue;
      // Don't block the redirect target itself - that would loop the page.
      if (useRedirect && redirectHost && blocksHost(entry, redirectHost)) continue;
      rules.push({
        id: id++,
        priority: 1,
        action,
        condition: { urlFilter, resourceTypes: [...RESOURCE_TYPES] },
      });
    }
    return rules;
  },
};
