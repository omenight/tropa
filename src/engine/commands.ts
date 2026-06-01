// Keyboard shortcut handler (commands.onCommand).
//
// Ported from legacy/content/commands.js. The handler stays inert until the
// manifest declares `commands` (Shortcuts panel, TODO 4.4) - declaring a
// shortcut is what makes the browser fire onCommand. pref.commands maps each
// command id to a "hostname:port" target chosen in that panel.
//
// onCommand passes (command, tab); the tab arg landed in Firefox 126
// (Bugzilla #1843866) and in Chrome long ago. commands is unavailable on
// Android, so the listener is registered defensively.

import { Proxy } from './proxy';
import { OnRequest } from './on-request';
import { isFirefox } from '../lib/browser-detect';
import { prefStore, normaliseMode, type Pref, type ProxyEntry } from '../lib/pref';

class Commands {
  static {
    browser.commands?.onCommand.addListener((name, tab) => this.process(name, tab));
  }

  static async process(name: string, tab?: Browser.tabs.Tab): Promise<void> {
    // Tab Proxy is Firefox-only
    const tabProxy = name === 'setTabProxy' || name === 'unsetTabProxy';
    if (!isFirefox && tabProxy) return;

    const pref = await prefStore.getValue();

    // under enterprise policy, only Tab Proxy is allowed
    if (pref.managed && !tabProxy) return;

    const host = pref.commands[name];
    let proxy: ProxyEntry | undefined;

    switch (name) {
      case 'proxyByPatterns':
        this.set(pref, 'pattern');
        break;

      // legacy 'disable' command -> collapsed 'off' mode
      case 'disable':
        this.set(pref, 'off');
        break;

      case 'setProxy':
        if (host) this.set(pref, host);
        break;

      case 'includeHost':
      case 'excludeHost':
        if (!host) break;
        proxy = this.findProxy(pref, host);
        if (proxy && tab) Proxy.includeHost(pref, proxy, tab, name);
        break;

      case 'setTabProxy':
        if (!host) break;
        proxy = this.findProxy(pref, host);
        if (proxy && tab) OnRequest.setTabProxy(tab, proxy);
        break;

      case 'unsetTabProxy':
        if (tab) OnRequest.setTabProxy(tab);
        break;
    }
  }

  static findProxy(pref: Pref, host: string): ProxyEntry | undefined {
    return host ? pref.data.find((i) => i.active && host === `${i.hostname}:${i.port}`) : undefined;
  }

  // Mutate mode and persist; the background storage watch re-applies (Proxy.set).
  static set(pref: Pref, mode: string): void {
    pref.mode = normaliseMode(mode);
    prefStore.setValue(pref);
  }
}

export { Commands };
