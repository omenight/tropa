import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { prefStore, type Pref } from '../lib/pref';
import { Location } from '../engine/location';
import { isFirefox } from '../lib/browser-detect';

// Firefox-only: webRequest details carry `proxyInfo` (which proxy handled the
// request); Chrome's webRequest doesn't. The panel is hidden on Chromium.
const SHORT_TYPE: Record<string, string> = {
  main_frame: 'doc',
  sub_frame: 'frame',
  image: 'img',
  script: 'js',
  stylesheet: 'css',
  websocket: 'ws',
  xmlhttprequest: 'xhr',
  font: 'font',
  media: 'media',
  ping: 'ping',
  beacon: 'beacon',
};

interface LogEntry {
  id: number;
  time: string;
  method: string;
  type: string;
  url: string;
  host: string;
  doc: string;
  proxyKey: string;
  proxyType: string;
  proxyTitle: string;
  cc: string;
  container: string;
}

@customElement('logs-panel')
export class LogsPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private entries: LogEntry[] = [];
  @state() private paused = false;

  private pref: Pref | null = null;
  private counter = 0;
  private expanded = new Set<number>();

  // FF webRequest details carry proxyInfo / documentUrl / cookieStoreId, none of
  // which are in the cross-browser types. Returns undefined (non-blocking).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private onBefore = (e: any): undefined => {
    this.capture(e);
    return undefined;
  };

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
    if (isFirefox && browser.webRequest?.onBeforeRequest) {
      browser.webRequest.onBeforeRequest.addListener(this.onBefore, { urls: ['<all_urls>'] });
    }
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    browser.webRequest?.onBeforeRequest.removeListener(this.onBefore);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  private capture(e: any) {
    if (this.paused) return;
    const info = e.proxyInfo;
    if (!info || !info.host || info.type === 'direct') return; // proxied requests only

    let host = '';
    try {
      host = new URL(e.url).hostname;
    } catch {
      /* non-URL */
    }

    const proxyKey = `${info.host}:${info.port}`;
    const px = this.pref?.data.find((p) => `${p.hostname}:${p.port}` === proxyKey);

    const entry: LogEntry = {
      id: ++this.counter,
      time: new Date(e.timeStamp).toLocaleTimeString(),
      method: e.method || '',
      type: SHORT_TYPE[e.type] || e.type || '',
      url: e.url,
      host,
      doc: e.documentUrl || e.originUrl || '',
      proxyKey,
      proxyType: info.type || '',
      proxyTitle: px?.title || '',
      cc: px?.cc || '',
      container: e.cookieStoreId?.startsWith('firefox-container-')
        ? 'C' + e.cookieStoreId.slice(18)
        : e.incognito
          ? 'private'
          : '',
    };
    this.entries = [entry, ...this.entries].slice(0, 300);
  }

  private toggle(id: number) {
    if (this.expanded.has(id)) this.expanded.delete(id);
    else this.expanded.add(id);
    this.requestUpdate();
  }

  render() {
    return html`
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 min-h-9">
          <h1 class="text-xl font-medium">Logs</h1>
          <div class="flex items-center gap-2">
            <button class=${BTN} @click=${() => (this.paused = !this.paused)}>
              ${this.paused ? 'Resume' : 'Pause'}
            </button>
            <button
              class=${BTN}
              @click=${() => {
                this.entries = [];
                this.expanded.clear();
              }}
            >
              Clear
            </button>
          </div>
        </div>

        <p class="text-xs text-faint leading-relaxed">
          Live log of requests routed through a proxy. Capture runs only while this page is open.
          ${this.entries.length} shown${this.paused ? ' (paused)' : ''}.
        </p>

        ${this.entries.length === 0
          ? html`<p class="text-sm text-faint py-8 text-center">
              No proxied requests yet. Browse a site that one of your proxies handles.
            </p>`
          : this.renderTable()}
      </div>
    `;
  }

  private renderTable() {
    return html`
      <div class="border border-border rounded-lg overflow-hidden">
        <div
          class="grid grid-cols-[4.5rem_3rem_1fr_9rem] gap-x-3 px-3 py-2 bg-surface text-[10px] uppercase tracking-wide text-faint"
        >
          <span>Time</span><span>Type</span><span>Host</span><span>Proxy</span>
        </div>
        <div class="divide-y divide-border/70 max-h-[70vh] overflow-y-auto">
          ${repeat(this.entries, (e) => e.id, (e) => this.renderRow(e))}
        </div>
      </div>
    `;
  }

  private renderRow(e: LogEntry) {
    const open = this.expanded.has(e.id);
    const proxyName = e.proxyTitle || e.proxyKey;
    const country = Location.get(e.cc);
    return html`
      <div>
        <button
          class="w-full grid grid-cols-[4.5rem_3rem_1fr_9rem] gap-x-3 items-center px-3 py-1.5 text-left text-sm hover:bg-surface/60"
          @click=${() => this.toggle(e.id)}
        >
          <span class="text-xs font-mono text-faint tabular-nums">${e.time}</span>
          <span class="text-[10px] uppercase tracking-wide text-faint">${e.type}</span>
          <span class="min-w-0 truncate text-fg">${e.host}</span>
          <span class="min-w-0 truncate text-xs text-muted">${proxyName}</span>
        </button>
        ${open
          ? html`<div class="px-3 pb-2 pt-1 text-xs space-y-0.5 bg-page/40">
              ${this.detail('URL', e.url)}
              ${e.doc ? this.detail('Document', e.doc) : nothing}
              ${this.detail('Method', e.method)}
              ${this.detail(
                'Proxy',
                `${e.proxyType} ${e.proxyKey}${country ? ' (' + country + ')' : ''}`,
              )}
              ${e.container ? this.detail('Context', e.container) : nothing}
            </div>`
          : nothing}
      </div>
    `;
  }

  private detail(label: string, value: string) {
    return html`
      <div class="flex gap-2">
        <span class="shrink-0 w-20 text-faint">${label}</span>
        <span class="min-w-0 break-all font-mono text-muted">${value}</span>
      </div>
    `;
  }
}

const BTN =
  'inline-flex items-center text-xs leading-none rounded px-2.5 py-1 border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';

declare global {
  interface HTMLElementTagNameMap {
    'logs-panel': LogsPanel;
  }
}
