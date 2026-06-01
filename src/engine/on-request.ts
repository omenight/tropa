// Firefox per-request proxy engine (proxy.onRequest).
//
// Chrome has no equivalent - it routes via proxy.settings + a generated PAC
// script (see proxy.ts). This handler is registered only when proxy.onRequest
// exists, so the file is inert on Chromium.
//
// Each request is resolved through: global passthrough -> tab proxy -> incognito
// -> container -> mode (off / single proxy / pattern). Tab-proxy state is
// mirrored to storage.session because the MV3 service worker can unload.
//
// proxy.onRequest only sees http/https/ws/wss; it cannot catch hosts the user
// has redirected to 127.0.0.1 in their hosts file.

import { Pattern } from './pattern.js';
import { Action } from './action';
import { activePassthrough, type Pref } from '../lib/pref';

// Request detail fields we read off proxy.onRequest.
interface RequestDetails {
  url: string;
  tabId: number;
  type: string;
  incognito?: boolean;
  cookieStoreId?: string;
}

// What we hand back to Firefox. type 'direct' means "do not proxy".
interface ProxyInfo {
  type: string;
  host?: string;
  port?: number;
  username?: string;
  password?: string;
  proxyDNS?: boolean;
  proxyAuthorizationHeader?: string;
}

// proxy.onRequest is Firefox-only and absent from WXT's (Chrome-shaped) proxy
// types, so we reach it through a narrow cast.
interface OnRequestApi {
  addListener(
    callback: (details: RequestDetails) => ProxyInfo | void,
    filter: { urls: string[] },
  ): void;
}

// Firefox tabs carry cookieStoreId (containers); the shared Tab type omits it.
type FirefoxTab = Browser.tabs.Tab & { cookieStoreId?: string };

// Fields shared by a stored ProxyEntry and the pattern-compiled form below.
interface ProxyLike {
  type: string;
  hostname: string;
  port: string;
  username: string;
  password: string;
  proxyDNS: boolean;
  title: string;
  cc: string;
  city: string;
}

// A proxy with its patterns pre-compiled to RegExp source strings.
interface MatchProxy extends ProxyLike {
  include: string[];
  exclude: string[];
  tabProxy: string[];
}

// about:blank / about:newtab and http(s) URLs may carry a tab proxy.
function allowedTabProxy(url: string | undefined): boolean {
  return !!url && /^https?:\/\/.+|^about:(blank|newtab)$/.test(url);
}

export class OnRequest {
  static mode = 'off';
  // single-proxy mode target
  static proxy: ProxyLike | undefined;
  // proxy-by-pattern set
  static data: MatchProxy[] = [];
  // global passthrough RegExp sources
  static passthrough: string[] = [];
  // CIDR ranges as [paddedStart, paddedEnd] pairs
  static net: string[][] = [];
  // per-tab overrides (lost on SW unload, mirrored to storage.session)
  static tabProxy: Record<number, ProxyLike> = {};
  // incognito + per-container overrides
  static container: Record<string, ProxyLike | undefined> = {};
  // one-shot location probe: the tagged request URL is routed through this proxy
  // once (used by Proxy.detectLocation to read a proxy's real exit IP)
  static probe: { token: string; info: ProxyInfo } | null = null;
  private static interval: ReturnType<typeof setInterval> | undefined;

  static {
    const onRequest = (browser.proxy as unknown as { onRequest?: OnRequestApi }).onRequest;
    if (onRequest) {
      onRequest.addListener((e) => this.process(e), { urls: ['<all_urls>'] });
      browser.tabs.onUpdated.addListener((tabId, changeInfo, tab) =>
        this.onUpdated(tabId, changeInfo, tab),
      );
      browser.tabs.onRemoved.addListener((tabId) => {
        delete this.tabProxy[tabId];
      });
      browser.tabs.onCreated.addListener((tab) => this.checkPageAction(tab));

      // Keep the listener alive past the MV3 ~30s idle unload, otherwise
      // proxy.onRequest silently stops firing.
      // https://bugzilla.mozilla.org/show_bug.cgi?id=1771203
      // (Can trigger a DNS leak on reload in narrow cases:
      //  https://bugzilla.mozilla.org/show_bug.cgi?id=1882276)
      this.persist();
    }
  }

  static persist(): void {
    clearInterval(this.interval);
    this.interval = setInterval(() => browser.runtime.getPlatformInfo(), 25_000);
  }

  static init(pref: Pref): void {
    this.mode = pref.mode;
    const [passthrough, , net] = Pattern.getPassthrough(activePassthrough(pref));
    this.passthrough = passthrough;
    this.net = net;

    const data = pref.data.filter((i) => i.active && i.type !== 'pac' && i.hostname);

    // single proxy: mode is host:port and resolves to an active proxy
    this.proxy = /:\d+[^/]*$/.test(pref.mode)
      ? data.find((i) => pref.mode === `${i.hostname}:${i.port}`)
      : undefined;

    // proxy by pattern: keep only proxies that carry rules, compile the rules
    this.data = data
      .filter((i) => i.include[0] || i.exclude[0] || i.tabProxy?.[0])
      .map((item) => ({
        type: item.type,
        hostname: item.hostname,
        port: item.port,
        username: item.username,
        password: item.password,
        proxyDNS: item.proxyDNS,
        include: item.include.filter((p) => p.active).map((p) => Pattern.get(p.pattern, p.type)),
        exclude: item.exclude.filter((p) => p.active).map((p) => Pattern.get(p.pattern, p.type)),
        tabProxy: (item.tabProxy ?? [])
          .filter((p) => p.active)
          .map((p) => Pattern.get(p.pattern, p.type)),
        title: item.title,
        cc: item.cc,
        city: item.city,
      }));

    // incognito / container proxy
    this.container = {};
    for (const [rawKey, val] of Object.entries(pref.container ?? {})) {
      const key = rawKey.startsWith('container-') ? 'firefox-' + rawKey : rawKey;
      this.container[key] = val ? data.find((i) => val === `${i.hostname}:${i.port}`) : undefined;
    }

    // restore tab proxies mirrored before the last SW unload
    browser.storage.session.get('tabProxy').then((i) => {
      this.tabProxy = (i.tabProxy as Record<number, ProxyLike>) || {};
    });
  }

  static process(e: RequestDetails): ProxyInfo {
    this.persist();

    // location probe: route this one tagged request through the chosen proxy
    if (this.probe && e.url.includes(this.probe.token)) {
      const info = this.probe.info;
      this.probe = null;
      return info;
    }

    const { tabId } = e;
    const fromTab = tabId !== -1;

    this.processTabProxy(tabId, e.url, e);

    switch (true) {
      // local & global passthrough
      case this.bypass(e.url):
        this.setAction(tabId);
        return { type: 'direct' };

      // tab proxy
      case fromTab && !!this.tabProxy[tabId]:
        return this.processProxy(tabId, this.tabProxy[tabId]);

      // incognito proxy
      case fromTab && !!e.incognito && !!this.container.incognito:
        return this.processProxy(tabId, this.container.incognito);

      // container proxy
      case fromTab && !!e.cookieStoreId && !!this.container[e.cookieStoreId]:
        return this.processProxy(tabId, this.container[e.cookieStoreId]);

      // off, or a PAC URL is handled by proxy.settings, so pass direct here
      case this.mode === 'off':
      case this.mode.includes('://') && !/:\d+$/.test(this.mode):
        this.setAction(tabId);
        return { type: 'direct' };

      // proxy by pattern
      case this.mode === 'pattern':
        return this.processPattern(tabId, e.url);

      // single proxy for everything
      default:
        return this.processProxy(tabId, this.proxy);
    }
  }

  static processTabProxy(tabId: number, url: string, e: RequestDetails): void {
    if (this.mode !== 'pattern' || e.type !== 'main_frame' || this.tabProxy[tabId]) return;

    const match = (arr: string[]) => arr.some((i) => new RegExp(i, 'i').test(url));
    const proxy = this.data.find((i) => match(i.tabProxy));
    if (proxy) this.tabProxy[tabId] = proxy;
  }

  static processPattern(tabId: number, url: string): ProxyInfo {
    const match = (arr: string[]) => arr.some((i) => new RegExp(i, 'i').test(url));
    const proxy = this.data.find((i) => !match(i.exclude) && match(i.include));
    if (proxy) return this.processProxy(tabId, proxy);

    this.setAction(tabId);
    return { type: 'direct' };
  }

  static processProxy(tabId: number, proxy: ProxyLike | undefined): ProxyInfo {
    this.setAction(tabId, proxy);
    if (!proxy || !proxy.type || proxy.type === 'direct') return { type: 'direct' };
    return this.buildInfo(proxy);
  }

  // Build the proxy.onRequest response for a proxy. No side effects, so it is
  // reusable for the location probe.
  static buildInfo(proxy: ProxyLike): ProxyInfo {
    const { type, hostname: host, port, username, password, proxyDNS } = proxy;
    const auth = !!username && !!password && type.startsWith('http');

    const response: ProxyInfo = {
      // Firefox's API calls SOCKS5 "socks"
      type: type === 'socks5' ? 'socks' : type,
      host,
      // must be a number; tolerant of an augmented port string
      port: parseInt(port, 10),
      // only meaningful for SOCKS 4/5, must be a string (allow user without pass)
      username,
      password,
    };
    if (type.startsWith('socks')) response.proxyDNS = !!proxyDNS;
    // HTTP/HTTPS only: pre-send auth to cut webRequest.onAuthRequired round-trips
    if (auth) response.proxyAuthorizationHeader = 'Basic ' + btoa(`${username}:${password}`);

    return response;
  }

  // Per-tab toolbar indicator for the proxy that handled this tab (or none =
  // direct). Delegates to Action so Firefox and Chrome render identically.
  static setAction(tabId: number, item?: ProxyLike): void {
    Action.show(tabId, item);
  }

  // ---------- passthrough ----------
  // Firefox & Chrome never proxy localhost / 127.0.0.1/8 / ::1 by default.
  // https://bugzilla.mozilla.org/show_bug.cgi?id=1854324 (FF 137 localhost fix)
  static bypass(url: string): boolean {
    if (this.passthrough.some((i) => new RegExp(i, 'i').test(url))) return true;
    if (this.net[0] && this.isInNet(url)) return true;
    return false;
  }

  static isInNet(url: string): boolean {
    if (!/^[a-z]+:\/\/\d+(\.\d+){3}(:\d+)?\//.test(url)) return false;

    const ipa = url.split(/[:/.]+/, 5).slice(1);
    const ip = ipa.map((i) => i.padStart(3, '0')).join('');
    return this.net.some(([st, end]) => !!st && !!end && ip >= st && ip <= end);
  }

  // ---------- tab proxy ----------
  static setTabProxy(tab: FirefoxTab, pxy?: ProxyLike): void {
    if (!allowedTabProxy(tab.url) || (tab.url && this.bypass(tab.url))) return;
    if (tab.id === undefined) return;

    if (pxy) this.tabProxy[tab.id] = pxy;
    else delete this.tabProxy[tab.id];

    this.setAction(tab.id, pxy);
    browser.storage.session.set({ tabProxy: this.tabProxy });
  }

  // ---------- page action on update / create ----------
  static onUpdated(tabId: number, changeInfo: { status?: string }, tab: FirefoxTab): void {
    if (changeInfo.status !== 'complete') return;

    const pxy = this.tabProxy[tabId];
    if (pxy) this.setAction(tabId, pxy);
    else this.checkPageAction(tab);
  }

  static checkPageAction(tab: FirefoxTab): void {
    if (tab.id === undefined || tab.id === -1 || this.tabProxy[tab.id]) return;

    const pxy = tab.incognito
      ? this.container.incognito
      : tab.cookieStoreId
        ? this.container[tab.cookieStoreId]
        : undefined;
    if (pxy) this.setAction(tab.id, pxy);
  }
}
