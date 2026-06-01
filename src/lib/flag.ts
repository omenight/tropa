// Country-code and local-network helpers.
//
// Ported from legacy/content/flag.js, with the Unicode flag emoji dropped:
// flags are data, rendered by the UI as SVG, never emoji. The engine never
// needs a flag; only the UI does, via flagCode().

/** Normalise a country code to a lowercase ISO 3166-1 alpha-2 code, or '' when
 * it isn't a valid two-letter code. This is the key an SVG flag set looks up. */
export function flagCode(cc: string): string {
  return /^[a-z]{2}$/i.test(cc) ? cc.toLowerCase() : '';
}

/** True when a host is on the local machine or a private/link-local network.
 * Such hosts are never proxied by default; the UI shows a "local" glyph for
 * them instead of a country flag. Ranges match legacy Flag.isLocal exactly. */
export function isLocal(host: string): boolean {
  const isIP = /^[\d.:]+$/.test(host);
  switch (true) {
    // localhost / plain hostname (no dots) / *.localhost
    case !host.includes('.'):
    case host.endsWith('.localhost'):
    // IPv4 loopback 127.0.0.0/8, link-local 169.254.0.0/16, private 192.168.0.0/16
    case isIP && host.startsWith('127.'):
    case isIP && host.startsWith('169.254.'):
    case isIP && host.startsWith('192.168.'):
    // IPv6 loopback [::1], link-local [fe80::]/10
    case host.startsWith('[::1]'):
    case host.toUpperCase().startsWith('[FE80::]'):
      return true;
    default:
      return false;
  }
}
