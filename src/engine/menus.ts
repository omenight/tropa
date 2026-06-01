// Page context menu (contextMenus.onClicked).
//
// Ported from legacy/content/menus.js. Changes from legacy:
//   - Basic-edition gating dropped (Tropa ships no Basic edition).
//   - No flag emoji prefix on proxy entries (no emojis; native menus are plain
//     text and can't render an SVG flag anyway).
//   - English-only labels (i18n dropped).
//   - Fixed the dead Tab Proxy handler: legacy created a parent menu id
//     'tabProxy' but switched on 'setTabProxy', so clicks never fired. The
//     trailing blank entry (index past the data) is the "unset" action.
//
// contextMenus is unavailable on Android; the static block and init both no-op
// there. Menus.init is called from Proxy.set on every applied pref change.

import { Proxy } from './proxy';
import { OnRequest } from './on-request';
import { isFirefox } from '../lib/browser-detect';
import type { Pref, ProxyEntry } from '../lib/pref';

// English labels keyed by menu id.
const LABEL: Record<string, string> = {
  includeHost: 'Include Host',
  excludeHost: 'Exclude Host',
  tabProxy: 'Tab Proxy',
  unsetTabProxy: 'Unset Tab Proxy',
  openLinkTabProxy: 'Open Link in New Tab Proxy',
};

// The fields we read off a click; OnClickData is a structural superset.
interface ClickInfo {
  menuItemId: string | number;
  parentMenuItemId?: string | number;
  linkUrl?: string;
}

// What we feed contextMenus.create. Kept local so we don't depend on the exact
// polyfill type name; the create() call casts to the API's expected shape.
interface MenuCreate {
  id?: string;
  parentId?: string;
  title?: string;
  type?: 'separator';
  contexts?: string[];
  documentUrlPatterns?: string[];
}

type CreateProps = Parameters<typeof browser.contextMenus.create>[0];

export class Menus {
  static pref: Pref;
  static data: ProxyEntry[] = [];
  private static items: MenuCreate[] = [];

  static {
    browser.contextMenus?.onClicked.addListener((info, tab) => this.process(info, tab));
  }

  static init(pref: Pref): void {
    if (!browser.contextMenus) return; // not on Android

    this.pref = pref;
    // chrome.contextMenus.removeAll isn't promise-based -> use the callback
    browser.contextMenus.removeAll(() => this.addMenus(pref.data));
  }

  static addMenus(data: ProxyEntry[]): void {
    // active, non-PAC proxies, capped at 10
    this.data = data.filter((i) => i.active && i.type !== 'pac').slice(0, 10);
    if (!this.data[0]) return;

    const allowedPattern = !this.pref.managed;
    const documentUrlPatterns = ['http://*/*', 'https://*/*'];

    // menus.create requires an id for non-persistent (MV3) background scripts.
    // The Tab Proxy "unset" entry sits at index === data.length (proxy lookup
    // returns undefined -> clears the tab proxy).
    this.items = [
      ...(allowedPattern ? [{ id: 'includeHost', documentUrlPatterns }] : []),
      ...(allowedPattern ? [{ id: 'excludeHost', documentUrlPatterns }] : []),
      ...(allowedPattern && isFirefox
        ? [{ id: 'sep', type: 'separator' as const, documentUrlPatterns }]
        : []),
      ...(isFirefox ? [{ id: 'tabProxy' }] : []),
      ...(isFirefox
        ? [{ parentId: 'tabProxy', id: 'tabProxy' + this.data.length, title: LABEL.unsetTabProxy }]
        : []),
      ...(isFirefox ? [{ id: 'openLinkTabProxy', contexts: ['link'] }] : []),
    ];

    if (allowedPattern) this.addProxies('includeHost');
    if (allowedPattern) this.addProxies('excludeHost');
    if (isFirefox) this.addProxies('tabProxy');
    if (isFirefox) this.addProxies('openLinkTabProxy');

    for (const i of this.items) {
      if (i.type !== 'separator') i.title ||= (i.id && LABEL[i.id]) || i.id;
      i.contexts ||= ['all'];
      browser.contextMenus.create(i as CreateProps);
    }
  }

  static addProxies(parentId: string): void {
    this.data.forEach((i, index) =>
      this.items.push({
        parentId,
        id: parentId + index,
        title: i.title || `${i.hostname}:${i.port}`,
      }),
    );
  }

  static async process(info: ClickInfo, tab?: Browser.tabs.Tab): Promise<void> {
    const pref = this.pref;
    const id = String(info.parentMenuItemId ?? '');
    const index = Number(String(info.menuItemId).substring(id.length));
    const proxy = this.data[index];

    switch (id) {
      case 'includeHost':
      case 'excludeHost':
        if (proxy && tab) Proxy.includeHost(pref, proxy, tab, id);
        break;

      // --- Firefox only. proxy === undefined (the trailing entry) clears it.
      case 'tabProxy':
        if (tab) OnRequest.setTabProxy(tab, proxy);
        break;

      case 'openLinkTabProxy': {
        const newTab = await browser.tabs.create({});
        OnRequest.setTabProxy(newTab, proxy);
        if (newTab.id !== undefined && info.linkUrl) {
          browser.tabs.update(newTab.id, { url: info.linkUrl });
        }
        break;
      }
    }
  }
}
