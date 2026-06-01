import { Pattern } from '../engine/pattern.js';
import type { Pref, ProxyEntry } from './pref';

// The "match" pattern type was folded into Wildcard and removed from the UI.
// Convert any stored "match" patterns to their compiled regex, which preserves
// the exact same matching. Runs at background startup and on import. Idempotent.
// Returns true if anything changed (so the caller can persist).
export function migrateMatchPatterns(pref: Pref): boolean {
  let changed = false;

  const fix = (list: ProxyEntry['include']): ProxyEntry['include'] =>
    list.map((p) => {
      if (p.type !== 'match') return p;
      changed = true;
      return { ...p, type: 'regex', pattern: Pattern.get(p.pattern, 'match') };
    });

  for (const proxy of pref.data) {
    proxy.include = fix(proxy.include);
    proxy.exclude = fix(proxy.exclude);
    proxy.tabProxy = fix(proxy.tabProxy);
  }
  return changed;
}
