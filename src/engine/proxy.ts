// Proxy dispatcher.
//
// The Firefox/Chrome split is load-bearing:
//   - Firefox routes everything through proxy.onRequest (see on-request.ts);
//     only PAC-URL mode also touches proxy.settings. off / single / pattern do
//     NOT call proxy.settings.set on Firefox.
//   - Chrome routes everything through proxy.settings. Pattern mode is a
//     generated PAC script (getPacString) that compiles the same include/
//     exclude regex sources on-request.ts uses, so the two matchers agree.
//
// Both branches must change together when pattern semantics change.
//
// Refs:
// https://bugzilla.mozilla.org/show_bug.cgi?id=1725981 (proxy.settings on Android)
// https://issues.chromium.org/issues/40286640 (Chrome pacScript has no bypassList)

import { Authentication } from './authentication';
import { OnRequest } from './on-request';
import { Action } from './action';
import { Menus } from './menus';
import { Pattern } from './pattern.js';
import { isFirefox, isAndroid } from '../lib/browser-detect';
import { prefStore, activePassthrough, type Pref, type ProxyEntry, type DetectResult } from '../lib/pref';

interface Message {
  id: string;
  pref?: Pref;
  host?: string;
  proxy?: ProxyEntry;
  dark?: boolean;
  tab?: Browser.tabs.Tab;
  noDataChange?: boolean;
}

// Geo providers for Detect. Each "self" endpoint returns the caller's own IP
// details; routed through the proxy, that's the proxy's exit IP. Tried in order
// so one breaking doesn't kill detection (ipwho.is has been seen returning a
// non-JSON schema dump). ifconfig.me has no geolocation but is a rock-solid IP
// echo, so it's the last resort that at least yields the exit IP (the popup's
// main value); the country then stays manual. ipinfo.io needs the explicit
// /json path - the bare host serves HTML to a browser Accept header.
// TODO: make this user-selectable in the Network panel (4.3).
interface GeoProvider {
  name: string;
  url: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- provider JSON varies
  parse: (d: any) => { ip: string; cc: string; city: string } | null;
}

const GEO_PROVIDERS: GeoProvider[] = [
  {
    name: 'ipinfo.io',
    url: 'https://ipinfo.io/json',
    parse: (d) => (d && d.ip ? { ip: d.ip, cc: d.country || '', city: d.city || '' } : null),
  },
  {
    name: 'ipwho.is',
    url: 'https://ipwho.is/',
    parse: (d) =>
      d && d.success !== false && d.ip ? { ip: d.ip, cc: d.country_code || '', city: d.city || '' } : null,
  },
  {
    name: 'ifconfig.me',
    url: 'https://ifconfig.me/all.json',
    parse: (d) => (d && d.ip_addr ? { ip: d.ip_addr, cc: '', city: '' } : null),
  },
];

// The single provider Detect should use (defaults to the first entry when the
// user hasn't chosen one). No automatic fallback - we don't contact services the
// user didn't pick. They switch providers in the Network panel if one is flaky.
function pickProvider(preferred?: string): GeoProvider {
  return GEO_PROVIDERS.find((p) => p.name === preferred) ?? GEO_PROVIDERS[0]!;
}

export class Proxy {
  static {
    browser.runtime.onMessage.addListener((message) => this.onMessage(message as Message));
  }

  static onMessage(message: Message): Promise<unknown> | undefined {
    const { id, pref, host, proxy, dark, tab, noDataChange } = message;
    switch (id) {
      case 'setProxy':
        if (pref) {
          Action.dark = !!dark;
          this.set(pref, noDataChange);
        }
        break;

      case 'includeHost':
      case 'excludeHost': {
        // The proxy object reference to pref is lost on Chrome when posted from
        // the popup, so look it up by host:port.
        if (!pref || !tab) break;
        const pxy = pref.data.find((i) => i.active && host === `${i.hostname}:${i.port}`);
        if (pxy) this.includeHost(pref, pxy, tab, id);
        break;
      }

      case 'setTabProxy':
        if (tab) OnRequest.setTabProxy(tab, proxy as ProxyEntry | undefined);
        break;

      case 'getTabProxy':
        // popup awaits this one
        return Promise.resolve(tab?.id !== undefined ? OnRequest.tabProxy[tab.id] : undefined);

      case 'detectLocation':
        // options page awaits a DetectResult
        return proxy
          ? this.detectLocation(proxy)
          : Promise.resolve({ ok: false, reason: 'No proxy.' } satisfies DetectResult);
    }
    return undefined;
  }

  // Detect a proxy's real exit IP + location by routing a geo lookup through it.
  // Firefox uses a one-shot proxy.onRequest probe (no disruption); Chrome has no
  // per-request routing, so it briefly switches proxy.settings and restores.
  // This is why a localhost proxy (Tor, a local VPN client) reports its real
  // exit IP instead of 127.0.0.1. Providers are tried in order, and the actual
  // failure reason is returned so the UI never falsely blames the proxy.
  static async detectLocation(proxy: ProxyEntry): Promise<DetectResult> {
    if (!proxy.hostname || proxy.type === 'direct' || proxy.type === 'pac') {
      return { ok: false, reason: 'Nothing to detect for this proxy type.' };
    }

    const pref = await prefStore.getValue();
    const provider = pickProvider(pref.ipProvider);
    const errors: string[] = [];

    // Fetch one provider routed through the proxy. Firefox re-arms the one-shot
    // probe per request; on Chrome the global switch is already in place.
    const tryProvider = async (p: GeoProvider) => {
      try {
        const buster = isFirefox
          ? '_tropa' + Math.random().toString(36).slice(2)
          : String(Date.now());
        if (isFirefox) OnRequest.probe = { token: buster, info: OnRequest.buildInfo(proxy) };
        const sep = p.url.includes('?') ? '&' : '?';
        const t0 = Date.now();
        const res = await fetch(`${p.url}${sep}_=${buster}`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(8000),
        });
        // Round-trip through the proxy to a known endpoint - used as the Verify
        // latency.
        const ms = Date.now() - t0;
        if (!res.ok) {
          errors.push(`${p.name}: HTTP ${res.status}`);
          return null;
        }
        // A broken provider may return non-JSON (e.g. an HTML challenge or a
        // schema dump); .catch keeps us moving to the next one.
        const geo = p.parse(await res.json().catch(() => null));
        if (!geo) {
          errors.push(`${p.name}: unexpected response`);
          return null;
        }
        return { ...geo, ms };
      } catch (e) {
        const err = e as { name?: string; message?: string };
        errors.push(
          `${p.name}: ${err.name === 'TimeoutError' ? 'timed out' : err.message || 'request failed'}`,
        );
        return null;
      }
    };

    try {
      if (isFirefox) {
        const geo = await tryProvider(provider);
        if (geo) return { ok: true, ...geo };
      } else {
        // Chrome: one brief global switch to query the provider. This momentarily
        // routes ALL traffic through the proxy, so it is button-only and the
        // editor warns the user. The 8s timeout + restore in finally bound the
        // window (an in-flight fetch keeps the SW alive).
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chrome.proxy config
        const value: any = { mode: 'fixed_servers', rules: Chrome.getSingleProxyRule(pref, proxy) };
        await browser.proxy.settings.set({ value, scope: 'regular' });
        try {
          const geo = await tryProvider(provider);
          if (geo) return { ok: true, ...geo };
        } finally {
          this.set(pref);
        }
      }
    } catch (e) {
      errors.push((e as { message?: string }).message || 'unexpected error');
    } finally {
      OnRequest.probe = null;
    }

    console.warn('[Tropa] detect failed:', errors.join(' | '));
    return { ok: false, reason: errors.join('; ') || 'Location lookup failed.' };
  }

  static async set(pref: Pref, noDataChange?: boolean): Promise<void> {
    const conf = await this.getSettings();
    // Chrome and not controlled by us -> bail
    if (!conf) return;

    if (!noDataChange) {
      Authentication.init(pref.data);
      Menus.init(pref);
    }

    // With no proxies at all there's nothing to route through.
    if (!pref.data[0]) pref.mode = 'off';

    // NOTE: legacy FoxyProxy fell back to routing everything through the first
    // proxy when Patterns mode had no rules at all. Dropped on purpose - it was
    // confusing: the popup showed "Patterns" selected while every site silently
    // went through one proxy (and it disagreed with the popup's own "unmatched"
    // site card). Patterns with no rules now means every site is direct, which
    // matches site-match.ts and the Route-this-site picker.

    if (isFirefox) Firefox.set(pref, conf);
    else Chrome.set(pref);

    // Repaint the toolbar indicator for the active tab(s) right away so a mode
    // switch (especially Off -> grey) shows immediately. On Firefox on-request.ts
    // still refines it per request (it knows tab/container pins).
    void Action.refreshActive(pref);
  }

  // Returns the current proxy.settings, or null when Chrome isn't letting us
  // control it. Android has no proxy.settings, so return a stand-in object.
  static async getSettings(): Promise<{ value?: unknown } | null> {
    if (isAndroid) return {};

    const conf = await browser.proxy.settings.get({});
    const control = ['controlled_by_this_extension', 'controllable_by_this_extension'].includes(
      conf.levelOfControl,
    );

    // TODO: per-state toolbar icons (TODO 7.4). The icon assets do not exist
    // yet, so only the title is updated for the not-controlled case.
    if (!control) {
      browser.action.setTitle({ title: 'Another extension controls the proxy settings' });
    }

    return !isFirefox && !control ? null : conf;
  }

  // ---------- include / exclude this host ----------
  static includeHost(pref: Pref, proxy: ProxyEntry, tab: Browser.tabs.Tab, inc: string): void {
    if (pref.managed) return;

    const url = this.getURL(tab.url);
    if (!url) return;

    const pat = {
      active: true,
      pattern: url.origin + '/',
      title: url.hostname,
      type: 'wildcard' as const,
    };

    if (inc === 'includeHost') proxy.include.push(pat);
    else proxy.exclude.push(pat);

    // Single-key storage layout: persist the whole pref. The background storage
    // watch re-applies; nudge immediately for pattern mode.
    prefStore.setValue(pref);
    if (pref.mode === 'pattern' && proxy.active) this.set(pref, true);
  }

  static getURL(str: string | undefined): URL | undefined {
    if (!str) return undefined;
    let url: URL;
    try {
      url = new URL(str);
    } catch {
      return undefined;
    }
    if (!['http:', 'https:'].includes(url.protocol)) return undefined;
    return url;
  }
}

class Firefox {
  // proxy.settings value is loosely typed (cross-browser); treat it as opaque.
  static async set(pref: Pref, conf: { value?: unknown }): Promise<void> {
    OnRequest.init(pref);

    if (isAndroid) return;
    if (!(await browser.extension.isAllowedIncognitoAccess())) return;

    // Retain the existing value: the Network panel is partly user-customisable.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- proxy.settings value is untyped across browsers
    const value = (conf.value ?? {}) as any;

    // PAC URL mode -> autoConfig. Everything else is handled by proxy.onRequest,
    // so clear proxy.settings.
    if (pref.mode.includes('://') && !/:\d+$/.test(pref.mode)) {
      value.proxyType = 'autoConfig';
      value.autoConfigUrl = pref.mode;
      value.passthrough = activePassthrough(pref).split(/[\s,;]+/).join(', ');
      browser.proxy.settings.set({ value });
    } else {
      browser.proxy.settings.clear({});
    }
  }
}

class Chrome {
  static async set(pref: Pref): Promise<void> {
    // value shape is Chrome's chrome.proxy config, not in the FF polyfill types.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chrome.proxy config
    const config: { value: any; scope: 'regular' } = { value: {}, scope: 'regular' };

    switch (true) {
      case pref.mode === 'off':
        config.value.mode = 'system';
        break;

      // PAC URL
      case pref.mode.includes('://') && !/:\d+$/.test(pref.mode):
        config.value.mode = 'pac_script';
        config.value.pacScript = { mandatory: true, url: pref.mode };
        break;

      // single proxy
      case pref.mode.includes(':'): {
        const pxy = this.findProxy(pref);
        if (!pxy) return;
        config.value.mode = 'fixed_servers';
        config.value.rules = this.getSingleProxyRule(pref, pxy);
        break;
      }

      // pattern
      default:
        config.value.mode = 'pac_script';
        config.value.pacScript = { mandatory: true, data: this.getPacString(pref) };
    }

    browser.proxy.settings.set(config);
    this.setIncognito(pref);
  }

  static findProxy(pref: Pref, host: string = pref.mode): ProxyEntry | undefined {
    return pref.data.find(
      (i) => i.active && i.type !== 'pac' && i.hostname && host === `${i.hostname}:${i.port}`,
    );
  }

  static async setIncognito(pref: Pref): Promise<void> {
    if (!(await browser.extension.isAllowedIncognitoAccess())) return;

    const incognito = pref.container?.incognito;
    const pxy = incognito ? this.findProxy(pref, incognito) : undefined;
    if (!pxy) {
      browser.proxy.settings.clear({ scope: 'incognito_persistent' });
      return;
    }

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- chrome.proxy config
    const value: any = { mode: 'fixed_servers', rules: this.getSingleProxyRule(pref, pxy) };
    browser.proxy.settings.set({ value, scope: 'incognito_persistent' });
  }

  static getSingleProxyRule(pref: Pref, pxy: ProxyEntry) {
    const pt = activePassthrough(pref);
    return {
      singleProxy: {
        scheme: pxy.type,
        host: pxy.hostname,
        port: parseInt(pxy.port, 10),
      },
      bypassList: pt ? pt.split(/[\s,;]+/) : [],
    };
  }

  static getProxyString(proxy: ProxyEntry): string {
    let { type } = proxy;
    const { hostname, port } = proxy;
    switch (type) {
      case 'direct':
        return 'DIRECT';
      // Chrome PAC has no HTTP keyword; PROXY is HTTP
      case 'http':
        type = 'PROXY' as ProxyEntry['type'];
        break;
      default:
        type = type.toUpperCase() as ProxyEntry['type'];
    }
    return `${type} ${hostname}:${parseInt(port, 10)}`;
  }

  static getPacString(pref: Pref): string {
    const [passthrough, net] = Pattern.getPassthrough(activePassthrough(pref));

    const data = pref.data
      .filter((i) => i.active && i.type !== 'pac' && i.hostname)
      .filter((i) => i.include[0] || i.exclude[0])
      .map((item) => ({
        str: this.getProxyString(item),
        include: item.include.filter((i) => i.active).map((i) => Pattern.get(i.pattern, i.type)),
        exclude: item.exclude.filter((i) => i.active).map((i) => Pattern.get(i.pattern, i.type)),
      }));

    // Chain any active locally-stored PAC scripts after the pattern rules.
    let pacData = pref.data
      .filter((i) => i.active && i.type === 'pac' && i.pacString)
      .map(
        (i, idx) =>
          i.pacString.replace('FindProxyForURL', '$&' + idx) +
          `\nconst find${idx} = FindProxyForURL${idx}(url, host);
if (find${idx} !== 'DIRECT') { return find${idx}; }`,
      )
      .join('\n\n');
    if (pacData) pacData = `\n${pacData}\n`;

    return String.raw`function FindProxyForURL(url, host) {
  const data = ${JSON.stringify(data)};
  const passthrough = ${JSON.stringify(passthrough)};
  const net = ${JSON.stringify(net)};
  const match = array => array.some(i => new RegExp(i, 'i').test(url));
  const inNet = () => net[0] && /^[\d.]+$/.test(host) && net.some(([ip, mask]) => isInNet(host, ip, mask));

  if (match(passthrough) || inNet()) { return 'DIRECT'; }
  for (const proxy of data) {
    if (!match(proxy.exclude) && match(proxy.include)) { return proxy.str; }
  }
  ${pacData}
  return 'DIRECT';
}`;
  }
}
