import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { prefStore, newProxy, proxyLabel, type Pref, type ProxyEntry } from '../lib/pref';
import * as icon from '../lib/icons';
// Side-effect import registers the <proxy-card> element; the type import is
// erased at build time. A single `import { ProxyCard }` would be stripped by
// esbuild since ProxyCard is only referenced in type positions below, which
// would leave the element unregistered (renders as an empty unknown tag).
import '../components/proxy-card';
import type { ProxyCard } from '../components/proxy-card';
import '../components/collapsible-hint';

// Stable per-object keys for the `repeat` directive. Proxy entries are mutated
// in place (never replaced), so the WeakMap key survives field edits; only
// add/duplicate create new objects and therefore new cards.
let cardIdCounter = 0;
const cardIds = new WeakMap<ProxyEntry, string>();
function cardKey(p: ProxyEntry): string {
  let id = cardIds.get(p);
  if (!id) {
    id = String(++cardIdCounter);
    cardIds.set(p, id);
  }
  return id;
}

interface PendingDelete {
  id: number;
  proxy: ProxyEntry;
  index: number;
  timer: ReturnType<typeof setTimeout>;
}

@customElement('proxies-panel')
export class ProxiesPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private query = '';
  // One entry per deleted proxy so rapid deletes each keep their own undo.
  @state() private pendingDeletes: PendingDelete[] = [];

  // Key of a card that should open + focus once rendered (after add/duplicate).
  private pendingOpenKey: string | null = null;
  private saveTimer?: ReturnType<typeof setTimeout>;
  private deleteIdCounter = 0;

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    // Flush any debounced edit so nothing is lost when navigating away.
    clearTimeout(this.saveTimer);
    this.pendingDeletes.forEach((d) => clearTimeout(d.timer));
    void this.flush();
  }

  // --- persistence ---------------------------------------------------------

  private scheduleSave() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 300);
  }

  private async flush() {
    if (this.pref) await prefStore.setValue(this.pref);
  }

  // --- structural mutations ------------------------------------------------

  private async addProxy() {
    if (!this.pref) return;
    const proxy = newProxy();
    // Seed the SOCKS DNS default from the Network panel preference (FF only;
    // undefined leaves newProxy()'s built-in true).
    if (this.pref.proxyDNS !== undefined) proxy.proxyDNS = this.pref.proxyDNS;
    this.pref.data = [...this.pref.data, proxy];
    this.pendingOpenKey = cardKey(proxy);
    this.requestUpdate();
    await this.flush();
  }

  private async deleteProxy(index: number) {
    if (!this.pref) return;
    const [proxy] = this.pref.data.splice(index, 1);
    if (!proxy) return;
    this.pref.data = [...this.pref.data];
    this.requestUpdate();
    await this.flush();

    const id = ++this.deleteIdCounter;
    const timer = setTimeout(() => this.dismissDelete(id), 5000);
    this.pendingDeletes = [...this.pendingDeletes, { id, proxy, index, timer }];
  }

  private dismissDelete(id: number) {
    const entry = this.pendingDeletes.find((d) => d.id === id);
    if (entry) clearTimeout(entry.timer);
    this.pendingDeletes = this.pendingDeletes.filter((d) => d.id !== id);
  }

  private async undoDelete(id: number) {
    if (!this.pref) return;
    const entry = this.pendingDeletes.find((d) => d.id === id);
    if (!entry) return;
    clearTimeout(entry.timer);
    // index is best-effort: later deletes may have shifted the array, so clamp.
    this.pref.data.splice(Math.min(entry.index, this.pref.data.length), 0, entry.proxy);
    this.pref.data = [...this.pref.data];
    this.pendingDeletes = this.pendingDeletes.filter((d) => d.id !== id);
    this.requestUpdate();
    await this.flush();
  }

  private async duplicateProxy(index: number) {
    if (!this.pref) return;
    const source = this.pref.data[index];
    if (!source) return;
    // Deep-ish clone so pattern arrays are independent objects.
    const copy: ProxyEntry = {
      ...source,
      include: source.include.map((p) => ({ ...p })),
      exclude: source.exclude.map((p) => ({ ...p })),
      tabProxy: source.tabProxy.map((p) => ({ ...p })),
    };
    this.pref.data.splice(index + 1, 0, copy);
    this.pref.data = [...this.pref.data];
    this.pendingOpenKey = cardKey(copy);
    this.requestUpdate();
    await this.flush();
  }

  private async moveProxy(index: number, dir: number) {
    if (!this.pref) return;
    const target = index + dir;
    if (target < 0 || target >= this.pref.data.length) return;
    const data = this.pref.data;
    const a = data[index];
    const b = data[target];
    if (!a || !b) return;
    data[index] = b;
    data[target] = a;
    this.pref.data = [...data];
    this.requestUpdate();
    await this.flush();
  }

  // --- event handlers from cards ------------------------------------------

  private onProxyChange = (e: Event) => {
    const immediate = (e as CustomEvent).detail?.immediate;
    if (immediate) void this.flush();
    else this.scheduleSave();
  };

  // --- lifecycle: open + focus a freshly added card -----------------------

  protected updated() {
    if (!this.pendingOpenKey) return;
    const card = this.querySelector<ProxyCard>(
      `proxy-card[data-key="${this.pendingOpenKey}"]`,
    );
    this.pendingOpenKey = null;
    if (!card) return;
    card.open = true;
    card.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    card.updateComplete.then(() => {
      card.querySelector<HTMLInputElement>('input[type="text"]')?.focus();
    });
  }

  // --- render --------------------------------------------------------------

  render() {
    if (!this.pref) {
      return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    }

    const q = this.query.trim().toLowerCase();
    const visible = q
      ? this.pref.data.filter(
          (p) =>
            p.title.toLowerCase().includes(q) ||
            p.hostname.toLowerCase().includes(q) ||
            p.pac.toLowerCase().includes(q),
        )
      : this.pref.data;

    return html`
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 min-h-9">
          <h1 class="text-xl font-medium">Proxies</h1>
          <button
            type="button"
            class="inline-flex items-center gap-1.5 leading-none text-sm rounded-md px-3 h-8 border border-accent bg-accent/10 hover:bg-accent/20 text-fg"
            @click=${this.addProxy}
          >
            ${icon.plus()} Add proxy
          </button>
        </div>

        ${this.renderHelp()}
        ${this.pref.data.length > 0 ? this.renderSearch() : nothing}
        ${this.pref.data.length === 0 ? this.renderEmpty() : this.renderList(visible)}
      </div>

      ${this.renderUndoToasts()}
    `;
  }

  private renderHelp() {
    return html`
      <collapsible-hint
        label="How routing works"
        storage-key="tropa.routingHelpOpen"
        .body=${html`
          <div class="space-y-3">
            <p class="text-muted">
              <span class="text-fg font-medium">The simple way:</span> pick one proxy in the
              toolbar popup and all your traffic goes through it. That's it - everything below is
              optional.
            </p>
            <div class="space-y-1.5">
              <p>
                <span class="text-fg font-medium">Patterns mode (advanced)</span> sends
                different sites through different proxies:
              </p>
              <ul class="list-disc pl-4 space-y-1 marker:text-faint">
                <li>
                  Tropa uses the <span class="text-fg">first</span> proxy (top to bottom)
                  whose <span class="text-fg">Include</span> rule matches - so the list
                  order is the priority.
                </li>
                <li>
                  An <span class="text-fg">Exclude</span> rule carves out exceptions: a site
                  it matches skips that proxy.
                </li>
                <li>If nothing matches, the site goes <span class="text-fg">direct</span> - not proxied.</li>
              </ul>
              <p class="text-faint">
                <span class="text-muted">Example:</span> put
                <code class="px-1 py-0.5 rounded bg-elevated text-fg">*.github.com/*</code>
                in a proxy's Include and only GitHub goes through it - everything else stays direct.
              </p>
            </div>
          </div>
        `}
      ></collapsible-hint>
    `;
  }

  private renderSearch() {
    return html`
      <label class="flex items-center gap-3 bg-surface border border-border rounded-md px-4 min-h-9">
        <span class="text-faint inline-flex">${icon.search()}</span>
        <input
          type="search"
          class="flex-1 bg-transparent text-sm outline-none placeholder:text-faint"
          placeholder="Search proxies"
          .value=${this.query}
          @input=${(e: Event) => (this.query = (e.target as HTMLInputElement).value)}
        />
      </label>
    `;
  }

  private renderEmpty() {
    return html`
      <div class="border border-dashed border-border rounded-lg px-6 py-12 text-center">
        <p class="text-sm text-muted">No proxies yet.</p>
        <button
          type="button"
          class="mt-4 inline-flex items-center gap-1.5 leading-none text-sm rounded-md px-3 h-8 border border-accent bg-accent/10 hover:bg-accent/20 text-fg"
          @click=${this.addProxy}
        >
          ${icon.plus()} Add your first proxy
        </button>
      </div>
    `;
  }

  private renderList(visible: ProxyEntry[]) {
    if (visible.length === 0) {
      return html`<p class="text-sm text-faint px-1 py-4">No proxies match "${this.query}".</p>`;
    }
    const data = this.pref!.data;
    return html`
      <div
        class="space-y-3"
        @proxy-change=${this.onProxyChange}
        @proxy-delete=${(e: Event) => this.deleteProxy(data.indexOf((e.target as ProxyCard).proxy))}
        @proxy-duplicate=${(e: Event) => this.duplicateProxy(data.indexOf((e.target as ProxyCard).proxy))}
        @proxy-move=${(e: Event) =>
          this.moveProxy(data.indexOf((e.target as ProxyCard).proxy), (e as CustomEvent).detail.dir)}
      >
        ${repeat(
          visible,
          cardKey,
          (proxy) => html`
            <proxy-card
              class="block"
              data-key=${cardKey(proxy)}
              .proxy=${proxy}
              .index=${data.indexOf(proxy)}
              .total=${data.length}
            ></proxy-card>
          `,
        )}
      </div>
    `;
  }

  private renderUndoToasts() {
    if (this.pendingDeletes.length === 0) return nothing;
    return html`
      <div class="fixed bottom-4 left-1/2 -translate-x-1/2 flex flex-col gap-2 items-center">
        ${repeat(this.pendingDeletes, (d) => d.id, (d) => this.renderToast(d))}
      </div>
    `;
  }

  private renderToast(d: PendingDelete) {
    const name = proxyLabel(d.proxy);
    return html`
      <div class="flex items-center gap-4 bg-elevated border border-border-strong rounded-md px-4 py-2.5 shadow-lg text-sm">
        <span>Deleted ${name}</span>
        <button
          type="button"
          class="text-accent font-medium hover:underline"
          @click=${() => this.undoDelete(d.id)}
        >
          Undo
        </button>
      </div>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'proxies-panel': ProxiesPanel;
  }
}
