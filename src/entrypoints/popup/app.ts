import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { prefStore, proxyLabel, tabProxyStore } from '../../lib/pref';
import type { Pref, ProxyEntry } from '../../lib/pref';
import { evaluateSite, excludesNotMatching } from '../../lib/site-match';
import { Location } from '../../engine/location';
import { isFirefox, isChromium } from '../../lib/browser-detect';
import * as icon from '../../lib/icons';

// Shared styling for the small contextual buttons in the site card.
const ACTION =
  'inline-flex items-center justify-center gap-1 text-xs px-2.5 py-1 rounded border border-border-strong hover:border-border-hover hover:bg-surface text-fg';

// Above this many active proxies the mode list gains a filter field.
const SEARCH_THRESHOLD = 8;

// Firefox stores the tab-proxy in storage.session as the on-request compiled
// shape (a subset of ProxyEntry); only these fields are needed for display.
type TabProxy = Pick<ProxyEntry, 'title' | 'hostname' | 'port' | 'type' | 'cc'>;

@customElement('popup-app')
export class PopupApp extends LitElement {
  // Light DOM so Tailwind utility classes work.
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private tab: Browser.tabs.Tab | null = null;
  // Selected target for "Route this site through" - empty means nothing picked
  // yet, so the user must choose explicitly (no implied/ambiguous pre-selection).
  @state() private routePick = '';
  // Filter text for the mode list (only shown past SEARCH_THRESHOLD proxies).
  @state() private filter = '';
  // Chrome: another extension holds proxy.settings, so our mode changes are inert.
  @state() private proxyTakenOver = false;
  // Firefox: private-window access not granted, so private windows won't proxy.
  @state() private incognitoBlocked = false;
  // Firefox: this tab is pinned to a specific proxy, overriding the mode/patterns.
  @state() private tabProxy: TabProxy | null = null;

  async connectedCallback() {
    super.connectedCallback();
    const [pref, tabs] = await Promise.all([
      prefStore.getValue(),
      browser.tabs.query({ active: true, currentWindow: true }),
    ]);
    this.pref = pref;
    this.tab = tabs[0] ?? null;

    // Chrome: detect another extension controlling proxy.settings. levelOfControl
    // is 'controlled_by_other_extensions' / 'not_controllable' when we can't win.
    if (isChromium) {
      const conf = await browser.proxy.settings.get({}).catch(() => null);
      this.proxyTakenOver =
        !!conf &&
        !['controlled_by_this_extension', 'controllable_by_this_extension'].includes(
          conf.levelOfControl,
        );
    }

    // Firefox-only: private-window access + per-tab proxy pin.
    if (isFirefox) {
      this.incognitoBlocked = !(await browser.extension.isAllowedIncognitoAccess().catch(() => true));
      const id = this.tab?.id;
      if (id !== undefined) {
        const all = await tabProxyStore.getValue().catch(() => ({}) as Record<number, TabProxy>);
        this.tabProxy = (all as Record<number, TabProxy>)[id] ?? null;
      }
    }
  }

  // True when the mode list is read-only: enterprise policy, or another Chrome
  // extension owns proxy.settings (our writes wouldn't take effect either way).
  private get locked(): boolean {
    return !!this.pref?.managed || this.proxyTakenOver;
  }

  private async setMode(mode: string) {
    if (this.locked || !this.pref || this.pref.mode === mode) return;
    const next = { ...this.pref, mode };
    this.pref = next;
    await prefStore.setValue(next);
  }

  render() {
    if (!this.pref) {
      return html`<div class="p-4 text-sm text-muted">Loading...</div>`;
    }

    return html`
      <header class="flex items-center justify-between px-4 py-3 border-b border-border">
        <span class="flex items-center gap-2 text-base font-medium">
          <span class="text-accent">${icon.logo(18)}</span>
          <span>Tropa</span>
        </span>
        <button
          type="button"
          class="text-muted hover:text-fg text-sm"
          @click=${() => browser.runtime.openOptionsPage()}
        >Options</button>
      </header>

      ${this.renderBanner()}
      ${this.renderTabProxy()}
      ${this.locked ? nothing : this.renderSiteCard()}
      ${this.renderModeList()}
      ${this.renderFooter()}
    `;
  }

  // Managed-policy / proxy-takeover banner. Replaces the site card; the mode list
  // below is rendered read-only. Managed takes priority (it implies takeover too).
  private renderBanner() {
    if (this.pref?.managed) {
      return this.banner(
        icon.lock(16),
        'Managed by your organization',
        'Tropa is controlled by an enterprise policy. Proxies and settings are read-only.',
      );
    }
    if (this.proxyTakenOver) {
      return this.banner(
        icon.shieldAlert(16),
        'Another extension controls the proxy',
        'A different extension is controlling your proxy settings, so Tropa cannot change them. Disable that extension to let Tropa take over.',
      );
    }
    return nothing;
  }

  private banner(glyph: TemplateResult, title: string, body: string) {
    return html`
      <section class="px-4 py-3 border-b border-border flex gap-2.5">
        <span class="text-warn mt-0.5 shrink-0">${glyph}</span>
        <div class="space-y-0.5">
          <div class="text-sm font-medium text-fg">${title}</div>
          <p class="text-xs text-muted leading-relaxed">${body}</p>
        </div>
      </section>
    `;
  }

  // Firefox: when a per-tab proxy is pinned it overrides the mode/patterns, so
  // surface it explicitly with a Clear action rather than leaving the site card
  // to imply the (now-overridden) pattern routing.
  private renderTabProxy() {
    if (!isFirefox || !this.tabProxy) return nothing;
    const label = proxyLabel(this.tabProxy as ProxyEntry);
    return html`
      <section class="px-4 py-3 border-b border-border space-y-2">
        <div class="text-xs text-muted">
          This tab is pinned to <span class="text-fg">${label}</span>, overriding the mode below.
        </div>
        <button class=${ACTION} @click=${this.clearTabProxy}>${icon.x(13)} Clear tab proxy</button>
      </section>
    `;
  }

  private async clearTabProxy() {
    if (!this.tab) return;
    // The background owns the authoritative tab-proxy state (memory +
    // storage.session + toolbar badge); ask it to clear, then drop our copy.
    await browser.runtime.sendMessage({ id: 'setTabProxy', tab: this.tab, proxy: undefined });
    this.tabProxy = null;
  }

  private renderSiteCard() {
    // Hidden entirely when the user turns it off (Popup settings).
    if (this.pref?.popupSiteCard === false) return nothing;

    let url = '';
    let hostname = '';
    const tabUrl = this.tab?.url;
    if (tabUrl) {
      try {
        const u = new URL(tabUrl);
        // Only http(s) pages have a proxyable host. Extension pages, about:,
        // chrome://, file: etc. would otherwise surface the extension's own UUID.
        if (u.protocol === 'http:' || u.protocol === 'https:') {
          url = tabUrl;
          hostname = u.hostname;
        }
      } catch { /* not a URL */ }
    }

    // Extension pages, about:, chrome://, file:, new tab, etc. have no proxyable
    // host - hide the site card entirely rather than showing a dead "not
    // available" row.
    if (!hostname) return nothing;

    const pref = this.pref!;
    if (pref.data.length === 0) {
      return this.siteCard(
        hostname,
        'No proxies configured.',
        html`<button class=${ACTION} @click=${() => browser.runtime.openOptionsPage()}>Add a proxy</button>`,
      );
    }

    const state = evaluateSite(pref, url);
    switch (state.kind) {
      case 'off':
        return this.siteCard(hostname, 'Proxying is off for all sites.');
      case 'pac':
        return this.siteCard(hostname, 'Routing is handled by a PAC script.');
      case 'passthrough':
        return this.siteCard(
          hostname,
          'Bypassed - matches the passthrough list.',
          html`<button class=${ACTION} @click=${() => this.openOptions('#routing')}>Edit passthrough</button>`,
        );
      case 'single':
        return this.siteCard(
          hostname,
          html`All sites route through <span class="text-fg">${proxyLabel(state.proxy)}</span>.`,
        );
      case 'matched': {
        const site = this.siteOrigin();
        // Is this site here because of a rule we added for exactly it? If so
        // "Don't proxy" reverts that rule; otherwise (broad pattern) it excludes.
        const fromOwnRule =
          !!site && state.proxy.include.some((p) => p.active && p.pattern === site.origin + '/');
        return this.siteCard(
          hostname,
          html`Routed through <span class="text-fg">${proxyLabel(state.proxy)}</span>.`,
          html`<button class=${ACTION} @click=${() => this.dontProxy(state.proxy, fromOwnRule)}>Don't proxy this site</button>`,
        );
      }
      case 'excluded':
        return this.siteCard(
          hostname,
          html`Excluded from <span class="text-fg">${proxyLabel(state.proxy)}</span>.`,
          html`<button class=${ACTION} @click=${() => this.stopExcluding(state.proxy)}>Stop excluding</button>`,
        );
      case 'unmatched':
        return this.siteCard(hostname, 'Not matched by any pattern.', this.renderRoutePicker());
    }
  }

  private siteCard(hostname: string, status: TemplateResult | string, action: unknown = nothing) {
    return html`
      <section class="px-4 py-3 border-b border-border space-y-2">
        <div class="text-sm font-medium truncate">${hostname}</div>
        <div class="text-xs text-muted">${status}</div>
        ${action}
        ${this.renderContainerHint()}
      </section>
    `;
  }

  // Firefox: when the active tab lives in a container (or a private window), point
  // the user to where per-container / incognito routing is configured. evaluateSite
  // can't see those pins, so this is a deep-link, not a claim about current state.
  private renderContainerHint() {
    if (!isFirefox) return nothing;
    const tab = this.tab as (Browser.tabs.Tab & { cookieStoreId?: string }) | null;
    const inContainer = !!tab && !!tab.cookieStoreId && tab.cookieStoreId !== 'firefox-default';
    if (!inContainer && !tab?.incognito) return nothing;
    const what = tab?.incognito ? 'private window' : 'container';
    return html`
      <button
        class="inline-flex items-center gap-1 text-xs text-muted hover:text-fg"
        @click=${() => this.openOptions('#routing')}
      >${icon.layers(13)} Manage ${what} routing</button>
    `;
  }

  private renderRoutePicker() {
    const proxies = this.pref!.data.filter((p) => p.active && p.type !== 'pac' && p.hostname);
    if (!proxies[0]) return nothing;
    const opts = proxies.map((p) => ({ key: `${p.hostname}:${p.port}`, label: proxyLabel(p) }));
    return html`
      <div class="flex items-center gap-2">
        <select
          class="flex-1 min-w-0 bg-surface border border-border-strong rounded px-2 py-1 text-xs outline-none focus:border-accent"
          .value=${this.routePick}
          @change=${(e: Event) => (this.routePick = (e.target as HTMLSelectElement).value)}
        >
          <option value="" disabled>Select a proxy...</option>
          ${opts.map((o) => html`<option value=${o.key}>${o.label}</option>`)}
        </select>
        <button
          class="${ACTION} shrink-0 disabled:opacity-40 disabled:hover:border-border-hover"
          ?disabled=${!this.routePick}
          @click=${() => this.routeThrough(this.routePick)}
        >Route here</button>
      </div>
    `;
  }

  // --- site-card actions (mutate pref; background watch re-applies) ---------

  private siteOrigin(): { origin: string; host: string } | null {
    const u = this.tab?.url;
    if (!u) return null;
    try {
      const parsed = new URL(u);
      return { origin: parsed.origin, host: parsed.hostname };
    } catch {
      return null;
    }
  }

  private async addPattern(proxy: ProxyEntry, bucket: 'include' | 'exclude') {
    const site = this.siteOrigin();
    if (!this.pref || !site) return;
    proxy[bucket] = [
      ...proxy[bucket],
      { active: true, pattern: site.origin + '/', title: site.host, type: 'wildcard' as const },
    ];
    await this.commitPref();
  }

  private async dontProxy(proxy: ProxyEntry, revertOwnRule: boolean) {
    const site = this.siteOrigin();
    if (!this.pref || !site) return;
    if (revertOwnRule) {
      // The site is routed by a rule added for exactly it - drop that include
      // (revert). The site returns to "unmatched" so a different proxy can be
      // picked, instead of being trapped in an "excluded" state.
      proxy.include = proxy.include.filter((p) => !(p.active && p.pattern === site.origin + '/'));
    } else {
      // Matched by a broader pattern - carve this one site out with an exclude.
      proxy.exclude = [
        ...proxy.exclude,
        { active: true, pattern: site.origin + '/', title: site.host, type: 'wildcard' as const },
      ];
    }
    await this.commitPref();
  }

  private async stopExcluding(proxy: ProxyEntry) {
    if (!this.pref || !this.tab?.url) return;
    proxy.exclude = excludesNotMatching(proxy, this.tab.url);
    await this.commitPref();
  }

  private async routeThrough(key: string) {
    if (!key) return;
    const proxy = this.pref?.data.find(
      (p) => p.active && p.type !== 'pac' && `${p.hostname}:${p.port}` === key,
    );
    if (!proxy) return;
    await this.addPattern(proxy, 'include');
  }

  private async commitPref() {
    if (!this.pref) return;
    const next = { ...this.pref, data: [...this.pref.data] };
    this.pref = next;
    await prefStore.setValue(next);
  }

  // Open the options page, optionally deep-linked to a hash route. A hash needs
  // an explicit URL (openOptionsPage can't carry one), so open it as a tab.
  private openOptions(hash = '') {
    if (hash) {
      browser.tabs.create({ url: browser.runtime.getURL(`/options.html${hash}`) });
      window.close();
    } else {
      browser.runtime.openOptionsPage();
    }
  }

  private renderModeList() {
    const pref = this.pref!;
    const active: ProxyEntry[] = pref.data.filter((p) => p.active);

    if (active.length === 0) {
      return html`
        <section class="px-4 py-6 text-sm text-muted text-center">
          <p>No proxies configured.</p>
          <button
            type="button"
            class="mt-3 text-fg underline"
            @click=${() => browser.runtime.openOptionsPage()}
          >Add a proxy</button>
        </section>
      `;
    }

    const showSearch = active.length > SEARCH_THRESHOLD;
    const q = this.filter.trim().toLowerCase();
    const shown = q ? active.filter((p) => this.proxyMatches(p, q)) : active;

    return html`
      <section class="py-2">
        ${showSearch ? this.renderSearch() : nothing}
        ${this.renderModeItem('off', 'Off')}
        ${shown.map((p) => this.renderProxyItem(p))}
        ${q && shown.length === 0
          ? html`<p class="px-4 py-2 text-xs text-faint">No proxies match "${this.filter.trim()}".</p>`
          : nothing}
        ${this.renderModeItem('pattern', 'Patterns')}
      </section>
    `;
  }

  private proxyMatches(p: ProxyEntry, q: string): boolean {
    const country = Location.get(p.cc) || p.cc;
    return [p.title, country, p.hostname, p.cc, p.city].some((s) => s && s.toLowerCase().includes(q));
  }

  private renderSearch() {
    return html`
      <div class="px-4 pb-2">
        <div
          class="flex items-center gap-2 bg-surface border border-border-strong rounded px-2 py-1.5 focus-within:border-accent"
        >
          <span class="text-faint">${icon.search(14)}</span>
          <input
            type="search"
            class="flex-1 min-w-0 bg-transparent text-sm outline-none placeholder:text-faint"
            placeholder="Filter proxies..."
            .value=${this.filter}
            @input=${(e: Event) => (this.filter = (e.target as HTMLInputElement).value)}
          />
        </div>
      </div>
    `;
  }

  private renderModeItem(value: string, label: string) {
    const checked = this.pref!.mode === value;
    return html`
      <label
        class="flex items-center gap-3 px-4 py-2 ${this.locked
          ? 'opacity-60'
          : 'cursor-pointer hover:bg-surface'}"
      >
        <input
          type="radio"
          name="mode"
          .value=${value}
          .checked=${checked}
          ?disabled=${this.locked}
          @change=${() => this.setMode(value)}
        />
        <span class="text-sm">${label}</span>
      </label>
    `;
  }

  private renderProxyItem(proxy: ProxyEntry) {
    // mode value stays host:port (or PAC url) regardless of how we label it
    const value = proxy.type === 'pac' ? proxy.pac : `${proxy.hostname}:${proxy.port}`;
    const checked = this.pref!.mode === value;
    const country = Location.get(proxy.cc) || proxy.cc;
    const hostPort = proxy.hostname ? `${proxy.hostname}:${proxy.port}` : '';
    const showExitIp = this.pref!.showExitIp !== false; // default on
    const address = showExitIp && proxy.ip ? proxy.ip : hostPort;

    // Display priority: label (title) first, then country, then the address.
    const parts = [proxy.title, country, address].filter(Boolean);
    const label = parts[0] || 'Proxy';
    const sub = parts.slice(1).join(' - ');

    return html`
      <label
        class="flex items-center gap-3 px-4 py-2 ${this.locked
          ? 'opacity-60'
          : 'cursor-pointer hover:bg-surface'}"
      >
        <input
          type="radio"
          name="mode"
          .value=${value}
          .checked=${checked}
          ?disabled=${this.locked}
          @change=${() => this.setMode(value)}
        />
        <span class="text-sm">${label}</span>
        ${sub ? html`<span class="text-xs text-faint ml-auto">${sub}</span>` : nothing}
      </label>
    `;
  }

  // Firefox: a one-line notice when private windows can't be proxied because the
  // add-on lacks private-window access (a user toggle in about:addons).
  private renderFooter() {
    if (!isFirefox || !this.incognitoBlocked) return nothing;
    return html`
      <section class="px-4 py-2.5 border-t border-border flex gap-2 text-xs text-muted">
        <span class="text-faint mt-0.5 shrink-0">${icon.info(13)}</span>
        <span>Private windows won't be proxied until you allow Tropa to run in them (about:addons -> Tropa -> Run in Private Windows).</span>
      </section>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'popup-app': PopupApp;
  }
}
