// Browser detection helpers. WXT auto-imports `browser` (cross-browser polyfill),
// so we only need to derive flags from runtime hints. See legacy/content/app.js
// for the original.

/**
 * True on Firefox (incl. Android). Detected via the extension URL scheme rather
 * than UA so it works under custom userAgents and browser forks.
 *
 * Do NOT switch to UA-based detection - issue 220 in the FoxyProxy Firefox repo
 * documents why that's unreliable.
 */
export const isFirefox = browser.runtime.getURL('').startsWith('moz-extension:');

/**
 * True on Android Firefox. proxy.settings is not implemented there
 * (Bugzilla #1725981); gate proxy.settings calls on this.
 */
export const isAndroid = navigator.userAgent.includes('Android');

/**
 * True on Chromium-family browsers (Chrome, Edge, Brave, Chromium).
 */
export const isChromium = !isFirefox;
