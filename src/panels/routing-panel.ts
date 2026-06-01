import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { live } from 'lit/directives/live.js';
import { prefStore, proxyLabel, type Pref } from '../lib/pref';
import { isFirefox } from '../lib/browser-detect';
import * as icon from '../lib/icons';
import '../components/collapsible-hint';

// A Firefox container identity, as returned by contextualIdentities.query.
interface Container {
  cookieStoreId: string;
  name: string;
  color: string;
}

// 'contextualIdentities' isn't in WXT's Chrome-shaped permission union; cast to
// the permissions.contains/request parameter type.
const CONTAINER_PERMISSION = {
  permissions: ['contextualIdentities'],
} as unknown as Parameters<typeof browser.permissions.contains>[0];

// Firefox's container color names -> a representative swatch. These are data
// colors (the user's own container colors), not theme UI, so a fixed map is fine.
const CONTAINER_COLORS: Record<string, string> = {
  blue: '#37adff',
  turquoise: '#00c79a',
  green: '#51cd00',
  yellow: '#ffcb00',
  orange: '#ff9f00',
  red: '#ff613d',
  pink: '#ff4bda',
  purple: '#af51f5',
  toolbar: '#7c7c7d',
};

// pref.passthrough is a one-entry-per-line list; a leading "#" disables a line
// (the engine ignores it, see lib/pref activePassthrough). It stores the address
// rows plus the <local> token. Local sites live in pref.localSites (bare domains).
//
// Cards mode edits these as three separate blocks. Text mode shows them merged
// into one box with "# Local hostnames / # Local sites / # Addresses" service
// headers; those headers exist only in the text view (buildMergedText /
// parseMerged) and are never written to storage - the stored shape stays clean.

function entryType(e: string): 'CIDR' | 'IP' | 'wildcard' | 'domain' {
  const v = e.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}\/\d{1,2}$/.test(v)) return 'CIDR';
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(v)) return 'IP';
  if (v.includes('*')) return 'wildcard';
  return 'domain';
}

// Returns an error message if the entry's format is wrong, else ''.
function entryError(v: string): string {
  const s = v.trim().replace(/^#+\s*/, '');
  if (!s || s === '<local>') return '';
  if (/\s/.test(s)) return 'spaces not allowed (one entry per line)';
  if (/^\d{1,3}(\.\d{1,3}){3}(\/\d{1,2})?$/.test(s)) return ''; // IP or CIDR
  if (/^(\*:\/\/|[a-z][a-z0-9+.-]*:\/\/)?[a-z0-9*]([a-z0-9*.\-]*[a-z0-9*])?(:\d+)?(\/.*)?$/i.test(s)) {
    return '';
  }
  return 'not a valid domain, IP, CIDR, or wildcard';
}

interface Entry {
  id: number;
  value: string;
  active: boolean;
}
let entryId = 0;

@customElement('routing-panel')
export class RoutingPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private items: Entry[] = []; // address/domain rows (not <local>)
  @state() private local = false; // the <local> token, shown as a checkbox
  @state() private localSitesValue = ''; // pref.localSites, one domain per line
  @state() private siteDraft = ''; // local-sites chip input being typed
  @state() private draft = ''; // text-mode working copy
  // 'cards' or 'text'; persisted so the chosen edit mode sticks.
  @state() private mode: 'cards' | 'text' =
    localStorage.getItem('tropa.routingMode') === 'text' ? 'text' : 'cards';

  // Firefox container routing (cookieStoreId -> proxy). Loaded on demand.
  @state() private containers: Container[] = [];
  @state() private containerAccess = false; // contextualIdentities permission held
  @state() private incognitoAllowed = true; // private-window access granted

  private saveTimer?: ReturnType<typeof setTimeout>;

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
    this.syncFromPref();
    if (isFirefox) void this.loadContainers();
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    // Flush a pending debounced write so navigating away doesn't drop edits.
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = undefined;
      void (this.mode === 'text' ? this.commitDraft() : this.commit());
    }
  }

  private syncFromPref() {
    const raw = this.pref?.passthrough ?? '';
    const items: Entry[] = [];
    this.local = false;
    for (const rawLine of raw.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const active = !line.startsWith('#');
      const value = (active ? line : line.replace(/^#+\s*/, '')).trim();
      if (!value) continue; // a bare "#" comment line
      if (value === '<local>') {
        if (active) this.local = true;
        continue;
      }
      items.push({ id: ++entryId, value, active });
    }
    this.items = items;
    // normalise to one-per-line for display, matching the rest of the panel
    this.localSitesValue = (this.pref?.localSites ?? '')
      .split(/[\s,;]+/)
      .filter(Boolean)
      .join('\n');
    // text-mode draft is the merged, section-labeled view (not the raw store),
    // so re-entering the page in Text mode shows the same thing the user left.
    this.draft = this.buildMergedText();
  }

  // The clean stored form: address rows (# = disabled) plus the <local> token.
  private serialize(items: Entry[], local: boolean): string {
    const lines: string[] = [];
    for (const it of items) {
      const v = it.value.trim();
      if (!v) continue;
      lines.push(it.active ? v : `#${v}`);
    }
    if (local) lines.push('<local>');
    return lines.join('\n');
  }

  private buildString(): string {
    return this.serialize(this.items, this.local);
  }

  private async commit() {
    if (!this.pref) return;
    const value = this.buildString();
    this.pref = { ...this.pref, passthrough: value };
    this.draft = value;
    await prefStore.setValue(this.pref);
  }

  private scheduleCommit() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.commit(), 400);
  }

  // --- cards-mode actions --------------------------------------------------

  private addItem() {
    this.items = [{ id: ++entryId, value: '', active: true }, ...this.items];
    this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.pt-entry')?.focus());
  }

  private updateItem(id: number, value: string) {
    const it = this.items.find((i) => i.id === id);
    if (!it) return;
    it.value = value;
    this.requestUpdate(); // refresh tag + validation live
    this.scheduleCommit();
  }

  private setActive(id: number, active: boolean) {
    const it = this.items.find((i) => i.id === id);
    if (!it) return;
    it.active = active;
    this.requestUpdate();
    void this.commit();
  }

  private removeItem(id: number) {
    this.items = this.items.filter((i) => i.id !== id);
    void this.commit();
  }

  private toggleLocal(on: boolean) {
    this.local = on;
    void this.commit();
  }

  // --- local sites chips ---------------------------------------------------

  private get localSitesList(): string[] {
    return this.localSitesValue
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  private async setLocalSites(list: string[]) {
    this.localSitesValue = list.join('\n');
    if (!this.pref) return;
    this.pref = { ...this.pref, localSites: this.localSitesValue };
    await prefStore.setValue(this.pref);
  }

  // Accepts one token or a pasted "fr cn ru"; normalises to bare lowercase
  // domains and dedupes against the existing chips.
  private addLocalSites(raw: string) {
    this.siteDraft = '';
    const incoming = raw
      .split(/[\s,;]+/)
      .map((s) => s.trim().replace(/^\*?\.?/, '').toLowerCase())
      .filter(Boolean);
    if (!incoming.length) return;
    const list = this.localSitesList;
    for (const d of incoming) if (!list.includes(d)) list.push(d);
    void this.setLocalSites(list);
  }

  private removeLocalSite(domain: string) {
    void this.setLocalSites(this.localSitesList.filter((d) => d !== domain));
  }

  private onSiteDraftKey(e: KeyboardEvent) {
    const input = e.target as HTMLInputElement;
    if (e.key === 'Enter' || e.key === ',') {
      e.preventDefault();
      this.addLocalSites(input.value);
    } else if (e.key === 'Backspace' && !input.value) {
      const list = this.localSitesList;
      const last = list[list.length - 1];
      if (last) this.removeLocalSite(last);
    }
  }

  // --- text mode -----------------------------------------------------------

  // The merged, section-labeled view: Local hostnames + Local sites + Addresses
  // in one box. Headers are service comments, regenerated each time - they're a
  // presentation aid, not stored (parseMerged routes lines back to their store).
  private buildMergedText(): string {
    const out: string[] = ['# Local hostnames', this.local ? '<local>' : '# <local>', ''];
    out.push('# Local sites');
    const sites = this.localSitesValue
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map((d) => '*.' + d.replace(/^\*?\.?/, ''));
    out.push(...sites, '');
    out.push('# Addresses');
    for (const it of this.items) {
      const v = it.value.trim();
      if (!v) continue;
      out.push(it.active ? v : `#${v}`);
    }
    return out.join('\n');
  }

  // Parse the merged text back into the three stores. The section the cursor is
  // in routes a line; the <local> token self-identifies regardless of section.
  private parseMerged(text: string): { local: boolean; localSites: string; items: Entry[] } {
    let section: 'local' | 'sites' | 'addr' = 'addr';
    let local = false;
    const sites: string[] = [];
    const items: Entry[] = [];
    for (const rawLine of text.split('\n')) {
      const line = rawLine.trim();
      if (!line) continue;
      const lower = line.toLowerCase();
      if (/^#\s*local hostnames?\b/.test(lower)) { section = 'local'; continue; }
      if (/^#\s*local sites?\b/.test(lower)) { section = 'sites'; continue; }
      if (/^#\s*(addresses?|domains?)\b/.test(lower)) { section = 'addr'; continue; }
      const active = !line.startsWith('#');
      const value = (active ? line : line.replace(/^#+\s*/, '')).trim();
      if (!value) continue;
      if (value === '<local>') {
        if (active) local = true;
        continue;
      }
      if (section === 'sites') {
        // store the bare domain; activePassthrough re-expands to *.domain
        if (active) sites.push(value.replace(/^\*?\.?/, ''));
        continue;
      }
      items.push({ id: ++entryId, value, active });
    }
    return { local, localSites: sites.join('\n'), items };
  }

  private onTextInput(value: string) {
    this.draft = value;
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.commitDraft(), 400);
  }

  private async commitDraft() {
    if (!this.pref) return;
    const { local, localSites, items } = this.parseMerged(this.draft);
    this.pref = { ...this.pref, passthrough: this.serialize(items, local), localSites };
    await prefStore.setValue(this.pref);
  }

  private setMode(mode: 'cards' | 'text') {
    if (mode === this.mode) return;
    clearTimeout(this.saveTimer);
    if (mode === 'text') {
      this.draft = this.buildMergedText();
    } else {
      void (async () => {
        await this.commitDraft();
        this.syncFromPref(); // rebuild rows/checkbox/local-sites from the edited text
      })();
    }
    this.mode = mode;
    localStorage.setItem('tropa.routingMode', mode);
  }

  // --- Firefox container / private-window routing --------------------------

  private async loadContainers() {
    this.incognitoAllowed = await browser.extension.isAllowedIncognitoAccess().catch(() => false);
    this.containerAccess = await browser.permissions.contains(CONTAINER_PERMISSION).catch(() => false);
    if (this.containerAccess) await this.queryContainers();
  }

  private async queryContainers() {
    // contextualIdentities is Firefox-only and absent from WXT's Chrome-shaped
    // types; reach it through a narrow cast.
    const ci = (
      browser as unknown as { contextualIdentities?: { query(d: object): Promise<Container[]> } }
    ).contextualIdentities;
    if (!ci) {
      this.containers = [];
      return;
    }
    try {
      const list = await ci.query({});
      this.containers = list.map((c) => ({
        cookieStoreId: c.cookieStoreId,
        name: c.name,
        color: c.color,
      }));
    } catch {
      this.containers = [];
    }
  }

  private async requestContainerAccess() {
    const granted = await browser.permissions.request(CONTAINER_PERMISSION).catch(() => false);
    if (granted) {
      this.containerAccess = true;
      await this.queryContainers();
    }
  }

  // Active, routable proxies offered in the container/incognito selects.
  private get routableProxies() {
    return (this.pref?.data ?? []).filter((p) => p.active && p.type !== 'pac' && p.hostname);
  }

  private async setContainerProxy(key: string, value: string) {
    if (!this.pref) return;
    const container = { ...(this.pref.container ?? {}) };
    if (value) container[key] = value;
    else delete container[key];
    this.pref = { ...this.pref, container };
    await prefStore.setValue(this.pref);
  }

  private renderContainerCard() {
    return this.card(
      'Container & private window routing',
      html`Pin Firefox containers and private windows to a specific proxy, regardless of the active
      mode. Requests from that context always use the assigned proxy.`,
      this.routableProxies.length === 0
        ? html`<p class="text-xs text-faint">Add a proxy first to assign one here.</p>`
        : html`
            <div class="space-y-3">
              ${this.renderContextRow(
                html`${icon.eyeOff(15)} Private windows`,
                'incognito',
                this.incognitoAllowed
                  ? ''
                  : html`<span class="text-warn"
                      >Allow Tropa in private windows (about:addons -> Tropa) for this to take
                      effect.</span
                    >`,
              )}
              ${this.containerAccess
                ? this.containers.length
                  ? this.containers.map((c) =>
                      this.renderContextRow(
                        html`<span
                            class="inline-block w-2.5 h-2.5 rounded-full shrink-0"
                            style=${`background:${CONTAINER_COLORS[c.color] ?? CONTAINER_COLORS.toolbar}`}
                          ></span
                          >${c.name}`,
                        c.cookieStoreId,
                      ),
                    )
                  : html`<p class="text-xs text-faint">
                      No containers found. Create one in Firefox to route it.
                    </p>`
                : html`<button class=${ADD} @click=${this.requestContainerAccess}>
                    ${icon.layers(14)} Allow access to your containers
                  </button>`}
            </div>
          `,
    );
  }

  private renderContextRow(label: unknown, key: string, note: unknown = '') {
    const value = this.pref?.container?.[key] ?? '';
    return html`
      <div>
        <div class="flex items-center gap-3">
          <span class="flex items-center gap-2 text-sm text-fg w-40 shrink-0">${label}</span>
          <select
            class="flex-1 min-w-0 max-w-xs bg-page border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
            .value=${value}
            @change=${(e: Event) =>
              this.setContainerProxy(key, (e.target as HTMLSelectElement).value)}
          >
            <option value="" ?selected=${!value}>Direct (no proxy)</option>
            ${this.routableProxies.map((p) => {
              const v = `${p.hostname}:${p.port}`;
              return html`<option value=${v} ?selected=${v === value}>${proxyLabel(p)}</option>`;
            })}
          </select>
        </div>
        ${note ? html`<p class="text-xs text-muted mt-1 ml-40 pl-3">${note}</p>` : nothing}
      </div>
    `;
  }

  // --- render --------------------------------------------------------------

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    return html`
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 min-h-9">
          <h1 class="text-xl font-medium">Routing</h1>
          <select
            class="bg-surface border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
            .value=${this.mode}
            @change=${(e: Event) =>
              this.setMode((e.target as HTMLSelectElement).value as 'cards' | 'text')}
          >
            <option value="cards" ?selected=${this.mode === 'cards'}>Cards</option>
            <option value="text" ?selected=${this.mode === 'text'}>Text</option>
          </select>
        </div>

        ${this.mode === 'text'
          ? html`${this.renderFormatsHint()}${this.renderTextCard()}`
          : html`${this.renderLocalCard()}${this.renderLocalSitesCard()}${this.renderFormatsHint()}${this.renderListCard()}`}

        ${isFirefox ? this.renderContainerCard() : nothing}
      </div>
    `;
  }

  // Shared card shell, matching the Data panel's sections.
  private card(title: string, desc: unknown, content: unknown, headerAction: unknown = '') {
    return html`
      <section class="border border-border rounded-lg p-4 space-y-3 bg-surface/40">
        <div class="flex items-start justify-between gap-3">
          <div>
            <h2 class="text-sm font-medium text-fg">${title}</h2>
            <p class="mt-1 text-xs text-muted leading-relaxed">${desc}</p>
          </div>
          ${headerAction}
        </div>
        ${content}
      </section>
    `;
  }

  private renderLocalCard() {
    return this.card(
      'Local hostnames',
      html`Single-label names with no dots - like <code class=${CODE}>localhost</code>,
      <code class=${CODE}>router</code>, or <code class=${CODE}>intranet</code> - connect directly,
      never through a proxy.`,
      html`
        <label class="flex items-center gap-2 text-sm cursor-pointer w-fit">
          <input
            type="checkbox"
            class="accent-accent"
            .checked=${this.local}
            @change=${(e: Event) => this.toggleLocal((e.target as HTMLInputElement).checked)}
          />
          <span class="text-fg">Don't proxy local hostnames</span>
        </label>
      `,
    );
  }

  private renderLocalSitesCard() {
    return this.card(
      'Local sites',
      html`Keep your country's sites off the proxy to dodge VPN checks on local services and keep
      them fast. Add just the domain - <code class=${CODE}>ru</code> covers every
      <code class=${CODE}>.ru</code> site. Type one and press Enter; add a chip per country.`,
      this.renderSiteChips(),
    );
  }

  // A tag/chip input: each country domain is a removable pill, flowing
  // horizontally and wrapping, with a free-text field to add more.
  private renderSiteChips() {
    const sites = this.localSitesList;
    return html`
      <div
        class="flex flex-wrap items-center gap-1.5 w-full max-w-md bg-page border border-border-strong rounded px-2 py-1.5 focus-within:border-accent cursor-text"
        @click=${(e: Event) =>
          (e.currentTarget as HTMLElement).querySelector('input')?.focus()}
      >
        ${sites.map(
          (d) => html`
            <span
              class="inline-flex items-center gap-1 rounded bg-elevated border border-border-strong pl-2 pr-1 py-0.5 text-sm font-mono text-fg"
            >
              ${d}
              <button
                class="text-faint hover:text-danger leading-none"
                title="Remove"
                @click=${() => this.removeLocalSite(d)}
              >
                ${icon.x(12)}
              </button>
            </span>
          `,
        )}
        <input
          type="text"
          class="flex-1 min-w-24 bg-transparent text-sm font-mono outline-none placeholder:text-faint"
          placeholder=${sites.length ? 'add domain...' : 'ru'}
          .value=${live(this.siteDraft)}
          @input=${(e: Event) => (this.siteDraft = (e.target as HTMLInputElement).value)}
          @keydown=${(e: KeyboardEvent) => this.onSiteDraftKey(e)}
          @blur=${(e: Event) => this.addLocalSites((e.target as HTMLInputElement).value)}
        />
      </div>
    `;
  }

  private renderFormatsHint() {
    // Cards mode shows type tags + per-row validation, so the hint stays short.
    // Text mode is raw, so it gets the full reference (<local>, #, regex).
    const body =
      this.mode === 'cards'
        ? html`
            <div class="space-y-1">
              <p>
                Use <code class=${CODE}>*</code> as a wildcard -
                <code class=${CODE}>*.example.com</code> covers subdomains.
              </p>
              <p>IP and CIDR ranges work too (<code class=${CODE}>10.0.0.0/8</code>).</p>
            </div>
          `
        : html`
            <div class="space-y-1">
              <p>
                Use <code class=${CODE}>*</code> as a wildcard -
                <code class=${CODE}>*.example.com</code> covers subdomains.
              </p>
              <p>IP and CIDR ranges work too (<code class=${CODE}>10.0.0.0/8</code>).</p>
              <p>
                <code class=${CODE}>&lt;local&gt;</code> matches single-label hostnames (no dots),
                like <code class=${CODE}>localhost</code>.
              </p>
              <p>One entry per line; prefix a line with <code class=${CODE}>#</code> to disable it.</p>
              <p>For regex, use a proxy's Include / Exclude rules.</p>
            </div>
          `;
    return html`
      <collapsible-hint label="Pattern formats" storage-key="tropa.routingFormatsOpen" .body=${body}>
      </collapsible-hint>
    `;
  }

  private renderListCard() {
    return this.card(
      'Addresses & domains',
      'These always connect directly, in every mode. Toggle a row off to disable it without removing it.',
      html`
        ${this.items.length === 0
          ? html`<p class="text-xs text-faint">No entries yet.</p>`
          : html`<div class="space-y-1.5">
              ${repeat(this.items, (i) => i.id, (i) => this.renderEntry(i))}
            </div>`}
      `,
      html`<button class=${ADD} @click=${this.addItem}>${icon.plus(14)} Add entry</button>`,
    );
  }

  private renderEntry(entry: Entry) {
    const trimmed = entry.value.trim();
    const err = trimmed ? entryError(entry.value) : '';
    const tag = trimmed ? entryType(entry.value) : '';
    return html`
      <div class="flex items-center gap-2">
        <input
          type="checkbox"
          class="accent-accent shrink-0"
          title="Active"
          .checked=${entry.active}
          @change=${(e: Event) => this.setActive(entry.id, (e.target as HTMLInputElement).checked)}
        />
        <input
          type="text"
          class="pt-entry flex-1 min-w-0 bg-page border rounded px-2 py-1.5 text-sm font-mono outline-none focus:border-accent ${err
            ? 'border-danger'
            : 'border-border-strong'} ${entry.active ? '' : 'text-faint'}"
          placeholder="*.example.com or 10.0.0.0/8"
          title=${err}
          .value=${live(entry.value)}
          @input=${(e: Event) => this.updateItem(entry.id, (e.target as HTMLInputElement).value)}
        />
        <span
          class="shrink-0 w-16 text-center text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded ${tag &&
          entry.active
            ? 'bg-elevated text-muted'
            : tag
              ? 'bg-surface text-faint'
              : ''}"
        >
          ${tag}
        </span>
        <button
          class="shrink-0 text-faint hover:text-danger p-1"
          title="Remove"
          @click=${() => this.removeItem(entry.id)}
        >
          ${icon.x(14)}
        </button>
      </div>
    `;
  }

  private renderTextCard() {
    const issues = this.draft
      .split('\n')
      .map((l, i) => ({ n: i + 1, l: l.trim() }))
      .filter((x) => x.l && !x.l.startsWith('#'))
      .map((x) => ({ ...x, err: entryError(x.l) }))
      .filter((x) => x.err);
    return this.card(
      'Passthrough',
      html`One entry per line; prefix a line with <code class=${CODE}>#</code> to disable it. The
      <code class=${CODE}># Local hostnames</code>, <code class=${CODE}># Local sites</code>, and
      <code class=${CODE}># Addresses</code> headers label the sections and map back to the cards -
      keep them so each entry stays in the right place.`,
      html`
        <textarea
          class="w-full h-72 bg-page border border-border-strong rounded px-2 py-1.5 text-sm font-mono outline-none focus:border-accent resize-y"
          placeholder=${'# Local hostnames\n<local>\n\n# Local sites\n*.ru\n\n# Addresses\n*.example.com\n10.0.0.0/8'}
          .value=${this.draft}
          @input=${(e: Event) => this.onTextInput((e.target as HTMLTextAreaElement).value)}
          @blur=${() => this.commitDraft()}
        ></textarea>
        ${issues.length
          ? html`<div class="text-xs text-warn space-y-0.5">
              ${issues.map(
                (x) => html`<p>
                  Line ${x.n}: ${x.err} - <span class="font-mono text-warn">${x.l}</span>
                </p>`,
              )}
            </div>`
          : nothing}
      `,
    );
  }
}

const ADD =
  'inline-flex items-center gap-1 leading-none shrink-0 text-xs px-2 py-1 rounded border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';
const CODE = 'px-1 py-0.5 rounded bg-elevated text-fg';

declare global {
  interface HTMLElementTagNameMap {
    'routing-panel': RoutingPanel;
  }
}
