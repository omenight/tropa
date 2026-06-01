// Fetch a PAC script's text from a URL.
//
// Ported from legacy/content/pac.js, minus the Spinner/Popup UI coupling - the
// caller (the Proxies panel "store PAC locally" action) owns its own loading
// state. Used to cache a PAC script into ProxyEntry.pacString.

/** Fetch a PAC script as text. Throws on network failure so the caller can
 * surface the message; returns '' for an empty URL. */
export async function fetchPac(url: string): Promise<string> {
  if (!url) return '';
  const res = await fetch(url);
  return res.text();
}
