// Read-only evaluation of how the current pref routes a given URL, for the
// popup's "this site" card. Mirrors the engine (on-request.ts and the Chrome
// PAC matcher) but changes nothing - it only reports the state so the popup can
// offer the right contextual action.

import { Pattern } from '../engine/pattern.js';
import { activePassthrough, isPacMode, isSingleProxyMode, type Pref, type ProxyEntry } from './pref';

export type SiteState =
  | { kind: 'off' }
  | { kind: 'pac' }
  | { kind: 'passthrough' }
  | { kind: 'single'; proxy: ProxyEntry }
  | { kind: 'matched'; proxy: ProxyEntry }
  | { kind: 'excluded'; proxy: ProxyEntry }
  | { kind: 'unmatched' };

const matchAny = (sources: string[], url: string) =>
  sources.some((i) => new RegExp(i, 'i').test(url));

// Compile a pattern bucket to regex sources and test the URL against it.
function bucketMatches(patterns: ProxyEntry['include'], url: string): boolean {
  return matchAny(
    patterns.filter((p) => p.active).map((p) => Pattern.get(p.pattern, p.type)),
    url,
  );
}

// IPv4-in-CIDR check for the global passthrough, mirroring OnRequest.isInNet.
function inNet(url: string, net: string[][]): boolean {
  if (!net[0]) return false;
  if (!/^[a-z]+:\/\/\d+(\.\d+){3}(:\d+)?\//i.test(url)) return false;
  const ip = url
    .split(/[:/.]+/, 5)
    .slice(1)
    .map((i) => i.padStart(3, '0'))
    .join('');
  return net.some(([st, end]) => !!st && !!end && ip >= st && ip <= end);
}

export function evaluateSite(pref: Pref, url: string): SiteState {
  const mode = pref.mode;

  if (mode === 'off') return { kind: 'off' };
  if (isPacMode(mode)) return { kind: 'pac' };

  // global passthrough / <local> / CIDR is bypassed in every mode
  const [passthrough, , net] = Pattern.getPassthrough(activePassthrough(pref));
  if (matchAny(passthrough, url) || inNet(url, net)) return { kind: 'passthrough' };

  // single fixed proxy: every site routes through it
  if (isSingleProxyMode(mode)) {
    const proxy = pref.data.find(
      (p) => p.active && p.type !== 'pac' && `${p.hostname}:${p.port}` === mode,
    );
    return proxy ? { kind: 'single', proxy } : { kind: 'off' };
  }

  // pattern mode: first proxy whose include matches and exclude doesn't wins
  const active = pref.data.filter((p) => p.active && p.type !== 'pac' && p.hostname);
  for (const p of active) {
    if (bucketMatches(p.include, url) && !bucketMatches(p.exclude, url)) {
      return { kind: 'matched', proxy: p };
    }
  }
  // otherwise, if a proxy explicitly excludes this site, surface that
  for (const p of active) {
    if (bucketMatches(p.exclude, url)) return { kind: 'excluded', proxy: p };
  }
  return { kind: 'unmatched' };
}

// The excludes of `proxy` that do NOT match `url` - i.e. what should remain
// after a "Stop excluding this site" action in the popup.
export function excludesNotMatching(proxy: ProxyEntry, url: string): ProxyEntry['exclude'] {
  return proxy.exclude.filter((p) => !(p.active && matchAny([Pattern.get(p.pattern, p.type)], url)));
}
