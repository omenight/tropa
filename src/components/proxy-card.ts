import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { proxyLabel, type ProxyEntry, type Pattern, type PatternBucket, type PatternType, type ProxyType, type DetectResult } from '../lib/pref';
import { isFirefox, isChromium } from '../lib/browser-detect';
import { Pattern as PatternMatcher } from '../engine/pattern.js';
import { Location } from '../engine/location';
import { PATTERN_TYPES, PATTERN_TYPE_HELP } from '../lib/pattern-types';
import * as icon from '../lib/icons';

// Proxy types offered in the editor. `quic` is Chromium-only in practice; we
// still surface it but warn on Firefox. `direct` and `pac` change the visible
// field set (see the conditional sections in render()).
const PROXY_TYPES: { value: ProxyType; label: string }[] = [
  { value: 'http', label: 'HTTP' },
  { value: 'https', label: 'HTTPS' },
  { value: 'socks5', label: 'SOCKS5' },
  { value: 'socks4', label: 'SOCKS4' },
  { value: 'quic', label: 'QUIC' },
  { value: 'pac', label: 'PAC URL' },
  { value: 'direct', label: 'Direct' },
];

// Working row: a pattern plus which bucket it lives in. The card edits a flat
// list and writes back to proxy.include / .exclude / .tabProxy on every change.
interface PatternRowData extends Pattern {
  bucket: PatternBucket;
  invalid?: boolean;
}

let rowIdCounter = 0;
const rowIds = new WeakMap<PatternRowData, string>();
function rowKey(r: PatternRowData): string {
  let id = rowIds.get(r);
  if (!id) {
    id = String(++rowIdCounter);
    rowIds.set(r, id);
  }
  return id;
}

@customElement('proxy-card')
export class ProxyCard extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @property({ attribute: false }) proxy!: ProxyEntry;
  @property({ type: Number }) index = 0;
  @property({ type: Number }) total = 1;

  // Owned locally so panel re-renders (add/delete/reorder) don't reset it.
  @property({ type: Boolean }) open = false;

  @state() private showPassword = false;
  @state() private requiresAuth = false;
  @state() private rows: PatternRowData[] = [];
  @state() private verifying = false;
  @state() private verifyResult: DetectResult | null = null;

  // Holds credentials while auth is toggled off, so an accidental toggle does
  // not lose typed values within the session. Not persisted.
  private credStash: { username: string; password: string } | null = null;
  // Unique id for associating the country <datalist> with its <input>.
  private static idCounter = 0;
  private uid = ++ProxyCard.idCounter;

  connectedCallback() {
    super.connectedCallback();
    this.rows = this.buildRows();
    this.requiresAuth = !!(this.proxy.username || this.proxy.password);
  }

  private buildRows(): PatternRowData[] {
    const out: PatternRowData[] = [];
    for (const bucket of ['include', 'exclude', 'tabProxy'] as const) {
      for (const p of this.proxy[bucket] ?? []) out.push({ ...p, bucket });
    }
    return out;
  }

  // --- field editing -------------------------------------------------------

  private setField<K extends keyof ProxyEntry>(key: K, value: ProxyEntry[K], immediate = false) {
    this.proxy[key] = value;
    this.requestUpdate();
    this.emitChange(immediate);
  }

  private emitChange(immediate = false) {
    this.dispatchEvent(
      new CustomEvent('proxy-change', { detail: { immediate }, bubbles: true, composed: true }),
    );
  }

  private syncRows() {
    // Write the flat working list back into the three typed arrays, preserving
    // relative order within each bucket. Strip the UI-only fields.
    const strip = (r: PatternRowData): Pattern => ({
      type: r.type,
      title: r.title,
      pattern: r.pattern,
      active: r.active,
    });
    this.proxy.include = this.rows.filter((r) => r.bucket === 'include').map(strip);
    this.proxy.exclude = this.rows.filter((r) => r.bucket === 'exclude').map(strip);
    this.proxy.tabProxy = this.rows.filter((r) => r.bucket === 'tabProxy').map(strip);
    this.emitChange();
  }

  private addRow() {
    const row: PatternRowData = {
      bucket: 'include',
      type: 'wildcard',
      title: '',
      pattern: '',
      active: true,
    };
    this.rows = [...this.rows, row];
    // No sync yet: a blank pattern is dropped on save anyway. Focus the input.
    this.updateComplete.then(() => {
      const inputs = this.querySelectorAll<HTMLInputElement>('.pattern-input');
      inputs[inputs.length - 1]?.focus();
    });
  }

  private deleteRow(row: PatternRowData) {
    this.rows = this.rows.filter((r) => r !== row);
    this.syncRows();
  }

  private updateRow<K extends keyof PatternRowData>(row: PatternRowData, key: K, value: PatternRowData[K]) {
    row[key] = value;
    if (key === 'pattern' || key === 'type') row.invalid = false;
    this.requestUpdate();
    this.syncRows();
  }

  private validateRow(row: PatternRowData) {
    if (!row.pattern.trim()) {
      row.invalid = false;
    } else {
      row.invalid = !PatternMatcher.validate(row.pattern.trim(), row.type, false);
    }
    this.requestUpdate();
  }

  // --- derived flags -------------------------------------------------------

  private get isDirect() {
    return this.proxy.type === 'direct';
  }
  private get isPac() {
    return this.proxy.type === 'pac';
  }
  private get isSocks() {
    return this.proxy.type === 'socks4' || this.proxy.type === 'socks5';
  }
  private get needsServer() {
    return !this.isDirect && !this.isPac;
  }

  // Proxy types to offer for this browser. QUIC is Chromium-only, so it's hidden
  // on Firefox - except when the entry is already QUIC (e.g. from an import), so
  // it still displays and warns instead of silently showing the wrong type.
  private get availableTypes() {
    return PROXY_TYPES.filter(
      (t) => t.value !== 'quic' || isChromium || this.proxy.type === 'quic',
    );
  }

  // Whether username/password auth actually applies to this type on this browser.
  //   http/https: both browsers. quic: Chromium-only type, auth via onAuthRequired.
  //   socks5: Firefox only (Chrome's proxy API can't authenticate SOCKS).
  //   socks4: never (the protocol has no password auth).
  private get authSupported(): boolean {
    switch (this.proxy.type) {
      case 'http':
      case 'https':
      case 'quic':
        return true;
      case 'socks5':
        return isFirefox;
      default:
        return false;
    }
  }

  private get authUnsupportedReason(): string {
    if (this.proxy.type === 'socks4') {
      return 'SOCKS4 does not support username and password authentication.';
    }
    if (this.isSocks && isChromium) {
      return 'SOCKS authentication is not supported on Chrome - this is a Chrome limitation. Use Firefox for an authenticated SOCKS proxy.';
    }
    return 'Authentication is not available for this proxy type.';
  }

  // --- render --------------------------------------------------------------

  render() {
    return html`
      <details
        class="border border-border rounded-lg bg-surface/40 overflow-hidden"
        ?open=${this.open}
      >
        ${this.renderSummary()}
        <div class="border-t border-border px-4 py-4 space-y-5">
          ${this.renderBanners()}
          ${this.renderConnection()}
          ${this.needsServer ? this.renderAuth() : nothing}
          ${this.needsServer ? this.renderLocation() : nothing}
          ${this.renderRouting()}
          ${this.renderAdvanced()}
        </div>
      </details>
    `;
  }

  private renderSummary() {
    const hasServer = this.proxy.hostname || this.proxy.port;
    const id = this.isPac
      ? this.proxy.pac
      : hasServer
        ? `${this.proxy.hostname}:${this.proxy.port}`
        : '';
    const heading = proxyLabel(this.proxy);
    const sub = this.proxy.title && id ? id : '';
    const incCount = this.proxy.include?.length ?? 0;
    const excCount = this.proxy.exclude?.length ?? 0;
    const typeLabel = PROXY_TYPES.find((t) => t.value === this.proxy.type)?.label ?? this.proxy.type;

    return html`
      <summary
        class="flex items-center gap-3 px-4 py-2.5 cursor-pointer select-none list-none hover:bg-surface/60 [&::-webkit-details-marker]:hidden"
        @click=${this.onSummaryClick}
      >
        ${this.proxy.cc
          ? html`<span
              class="shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-elevated text-muted"
              title=${Location.get(this.proxy.cc) || this.proxy.cc}
              >${this.proxy.cc}</span
            >`
          : html`<span class="text-faint shrink-0 inline-flex">${icon.globe()}</span>`}

        <span class="min-w-0 flex-1">
          <span class="block text-sm font-medium truncate ${this.proxy.active ? '' : 'text-faint'}">
            ${heading}
          </span>
          ${sub ? html`<span class="block text-xs text-faint truncate">${sub}</span>` : nothing}
        </span>

        <span class="shrink-0 text-[10px] uppercase tracking-wide px-1.5 py-0.5 rounded bg-elevated text-muted">
          ${typeLabel}
        </span>
        ${incCount || excCount
          ? html`<span class="shrink-0 text-xs text-faint">${incCount}/${excCount}</span>`
          : nothing}

        <label class="shrink-0 inline-flex items-center" @click=${(e: Event) => e.stopPropagation()} title="Active">
          <input
            type="checkbox"
            class="accent-accent"
            .checked=${this.proxy.active}
            @change=${(e: Event) => this.setField('active', (e.target as HTMLInputElement).checked, true)}
          />
        </label>

        ${this.iconButton(icon.arrowUp(), 'Move up', () => this.move(-1), this.index === 0)}
        ${this.iconButton(icon.arrowDown(), 'Move down', () => this.move(1), this.index >= this.total - 1)}
        ${this.iconButton(icon.copy(), 'Duplicate', () => this.dispatchSimple('proxy-duplicate'))}
        ${this.iconButton(icon.trash(), 'Delete', () => this.dispatchSimple('proxy-delete'))}
        <span class="shrink-0 text-faint transition-transform ${this.open ? 'rotate-90' : ''}">
          ${icon.chevronRight()}
        </span>
      </summary>
    `;
  }

  private renderBanners() {
    // The SOCKS-auth-on-Chromium warning lives inline in the auth section (it's
    // tied to the auth toggle, not to whether credentials happen to be typed).
    const banners: TemplateResult[] = [];
    if (this.proxy.type === 'quic' && isFirefox) {
      banners.push(
        this.banner('QUIC proxies are not supported on Firefox - this is a Firefox limitation. Use Chrome for QUIC proxies.'),
      );
    }
    return banners.length ? html`<div class="space-y-2">${banners}</div>` : nothing;
  }

  private banner(text: string) {
    return html`
      <div class="flex gap-2 items-start rounded-md border border-warn/30 bg-warn/10 px-3 py-2 text-xs text-warn">
        <span class="shrink-0 inline-flex text-warn">${icon.alertTriangle()}</span>
        <span>${text}</span>
      </div>
    `;
  }

  private renderConnection() {
    return html`
      ${this.section('Connection')}
      <div class="grid grid-cols-2 gap-3">
        ${this.textField('Title', this.proxy.title, (v) => this.setField('title', v), { placeholder: 'Optional label' })}
        ${this.selectField('Type', this.proxy.type, this.availableTypes, (v) => this.setField('type', v as ProxyType, true))}
        ${this.isPac
          ? html`<div class="col-span-2">${this.textField('PAC URL', this.proxy.pac, (v) => this.setField('pac', v), { placeholder: 'https://example.com/proxy.pac' })}</div>`
          : this.needsServer
            ? html`
                ${this.textField('Hostname', this.proxy.hostname, (v) => this.setField('hostname', v), { placeholder: 'proxy.example.com', invalid: !this.proxy.hostname.trim() })}
                ${this.textField('Port', this.proxy.port, (v) => this.setField('port', v), { placeholder: '8080', invalid: !this.proxy.port.trim() })}
              `
            : nothing}
      </div>
    `;
  }

  private setRequiresAuth(on: boolean) {
    this.requiresAuth = on;
    if (on) {
      // Restore anything stashed when it was last turned off this session.
      if (this.credStash) {
        this.proxy.username = this.credStash.username;
        this.proxy.password = this.credStash.password;
        this.credStash = null;
        this.emitChange(true);
      }
    } else {
      this.credStash = { username: this.proxy.username, password: this.proxy.password };
      this.proxy.username = '';
      this.proxy.password = '';
      this.showPassword = false;
      this.emitChange(true);
    }
  }

  // --- verify: route through the proxy, fill location, report latency ------

  private async runVerify() {
    if (!this.proxy.hostname.trim() || this.verifying) return;
    this.verifying = true;
    this.verifyResult = null;

    let res: DetectResult | null = null;
    try {
      res = (await browser.runtime.sendMessage({
        id: 'detectLocation',
        proxy: this.proxy,
      })) as DetectResult;
    } catch {
      res = { ok: false, reason: 'Background worker did not respond.' };
    }

    this.verifying = false;
    this.verifyResult = res;
    if (res?.ok) {
      // Verify doubles as detection: fill the exit IP it found, plus country /
      // city when the provider returned them (keep manual entry otherwise).
      if (res.ip) this.proxy.ip = res.ip;
      if (res.cc) this.proxy.cc = res.cc;
      if (res.city) this.proxy.city = res.city;
      this.emitChange(true);
    }
    this.requestUpdate();
  }

  // The single status line for the Location section (no duplicated IP elsewhere):
  // testing -> latest result (latency + IP + country) / error / last-known IP.
  private renderVerifyStatus() {
    if (this.verifying) {
      return html`<p class="text-xs text-faint">Routing a test request...</p>`;
    }
    const r = this.verifyResult;
    if (r?.ok) {
      const country = Location.get(r.cc) || r.cc;
      const parts = [r.ms != null ? `${r.ms} ms` : 'OK', r.ip, country].filter(Boolean);
      return html`<p class="inline-flex items-center gap-1.5 text-xs text-success">
        ${icon.check(14)} <span class="font-mono">${parts.join(' - ')}</span>
      </p>`;
    }
    if (r) return html`<p class="text-xs text-warn">${r.reason}</p>`;
    if (this.proxy.ip) {
      return html`<p class="text-xs text-faint">
        Exit IP <span class="font-mono text-muted">${this.proxy.ip}</span>
      </p>`;
    }
    return nothing;
  }

  private setCountry(name: string) {
    const code = Location.toCode(name);
    if (code) this.setField('cc', code);
    else if (!name.trim()) this.setField('cc', '');
    // unrecognised free text -> leave the stored code unchanged
  }

  private renderAuth() {
    // When auth doesn't apply to this type/browser, lock the toggle rather than
    // offer a control that silently does nothing. Stored credentials are left
    // intact so the same proxy still authenticates on Firefox / after import.
    if (!this.authSupported) return this.renderAuthLocked();

    return html`
      ${this.section('Authentication')}
      <label class="flex items-center gap-2 text-sm cursor-pointer">
        <input
          type="checkbox"
          class="accent-accent"
          .checked=${this.requiresAuth}
          @change=${(e: Event) => this.setRequiresAuth((e.target as HTMLInputElement).checked)}
        />
        <span>Requires a username and password</span>
      </label>
      ${this.requiresAuth
        ? html`
            <div class="grid grid-cols-2 gap-3">
              ${this.textField('Username', this.proxy.username, (v) => this.setField('username', v), { autocomplete: 'off' })}
              <label class="block">
                <span class="block text-xs text-muted mb-1">Password</span>
                <span class="flex items-center gap-2">
                  <input
                    type=${this.showPassword ? 'text' : 'password'}
                    class="flex-1 min-w-0 bg-page border border-border-strong rounded px-2 py-1.5 text-sm focus:border-accent outline-none"
                    autocomplete="off"
                    .value=${this.proxy.password}
                    @input=${(e: Event) => this.setField('password', (e.target as HTMLInputElement).value)}
                  />
                  <button
                    type="button"
                    class="shrink-0 text-faint hover:text-fg p-1.5"
                    title=${this.showPassword ? 'Hide password' : 'Show password'}
                    @click=${() => (this.showPassword = !this.showPassword)}
                  >
                    ${this.showPassword ? icon.eyeOff() : icon.eye()}
                  </button>
                </span>
              </label>
            </div>
          `
        : nothing}
    `;
  }

  // Auth unavailable for this type/browser: no toggle to offer, just the reason
  // (warning icon + text via the shared banner). Stored credentials, if any, are
  // left intact so the same proxy still authenticates on Firefox / after import.
  private renderAuthLocked() {
    return html`
      ${this.section('Authentication')}
      ${this.banner(this.authUnsupportedReason)}
    `;
  }

  private renderLocation() {
    const listId = `cc-list-${this.uid}`;
    return html`
      <div class="flex items-center justify-between">
        ${this.section('Location')}
        <button
          type="button"
          class="inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded border border-border-strong hover:border-border-hover disabled:opacity-40 text-muted hover:text-fg"
          ?disabled=${this.verifying || !this.proxy.hostname.trim()}
          @click=${() => this.runVerify()}
        >
          ${this.verifying ? 'Verifying...' : 'Verify'}
        </button>
      </div>
      <div class="grid grid-cols-2 gap-3">
        <label class="block">
          <span class="block text-xs text-muted mb-1">Country</span>
          <input
            type="text"
            list=${listId}
            class="w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm focus:border-accent outline-none"
            placeholder="Search country"
            .value=${Location.get(this.proxy.cc)}
            @change=${(e: Event) => this.setCountry((e.target as HTMLInputElement).value)}
          />
          <datalist id=${listId}>
            ${Location.names().map((n) => html`<option value=${n}></option>`)}
          </datalist>
        </label>
        ${this.textField('City', this.proxy.city, (v) => this.setField('city', v))}
      </div>
      ${this.renderVerifyStatus()}
      ${isChromium
        ? html`<p class="text-xs text-faint">
            Verify briefly routes all traffic through this proxy on Chrome.
          </p>`
        : nothing}
    `;
  }

  private renderRouting() {
    return html`
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-1.5">
          ${this.section('Routing rules')}
          <span class="text-faint inline-flex" title=${PATTERN_TYPE_HELP}>${icon.info(13)}</span>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-1 leading-none text-xs text-muted hover:text-fg px-2 py-1 rounded border border-border-strong hover:border-border-hover"
          @click=${this.addRow}
        >
          ${icon.plus(14)} Add rule
        </button>
      </div>
      ${this.rows.length === 0
        ? html`<p class="text-xs text-faint">No rules. In Patterns mode this proxy is used for sites matched by its include rules.</p>`
        : html`
            <div class="space-y-1.5">
              ${repeat(this.rows, rowKey, (row) => this.renderRow(row))}
            </div>
          `}
    `;
  }

  private renderRow(row: PatternRowData) {
    const buckets: { value: PatternBucket; label: string }[] = [
      { value: 'include', label: 'Include' },
      { value: 'exclude', label: 'Exclude' },
      ...(isFirefox ? ([{ value: 'tabProxy' as const, label: 'Tab proxy' }]) : []),
    ];
    return html`
      <div class="flex items-center gap-2">
        <input
          type="checkbox"
          class="accent-accent shrink-0"
          title="Active"
          .checked=${row.active}
          @change=${(e: Event) => this.updateRow(row, 'active', (e.target as HTMLInputElement).checked)}
        />
        <select
          class="shrink-0 bg-page border border-border-strong rounded px-1.5 py-1 text-xs focus:border-accent outline-none"
          .value=${row.bucket}
          @change=${(e: Event) => this.updateRow(row, 'bucket', (e.target as HTMLSelectElement).value as PatternBucket)}
        >
          ${buckets.map((b) => html`<option value=${b.value} ?selected=${row.bucket === b.value}>${b.label}</option>`)}
        </select>
        <select
          class="shrink-0 bg-page border border-border-strong rounded px-1.5 py-1 text-xs focus:border-accent outline-none"
          .value=${row.type}
          @change=${(e: Event) => this.updateRow(row, 'type', (e.target as HTMLSelectElement).value as PatternType)}
        >
          ${PATTERN_TYPES.map((t) => html`<option value=${t.value} ?selected=${row.type === t.value}>${t.label}</option>`)}
        </select>
        <input
          type="text"
          class="pattern-input flex-1 min-w-0 bg-page border rounded px-2 py-1 text-xs font-mono focus:border-accent outline-none ${row.invalid ? 'border-danger' : 'border-border-strong'}"
          placeholder=${row.type === 'regex' ? '\\.example\\.com' : '*.example.com/*'}
          .value=${row.pattern}
          title=${row.invalid ? 'Invalid pattern for this type' : ''}
          @input=${(e: Event) => this.updateRow(row, 'pattern', (e.target as HTMLInputElement).value)}
          @blur=${() => this.validateRow(row)}
        />
        <button
          type="button"
          class="shrink-0 text-faint hover:text-danger p-1"
          title="Delete rule"
          @click=${() => this.deleteRow(row)}
        >
          ${icon.x(14)}
        </button>
      </div>
    `;
  }

  private renderAdvanced() {
    // proxyDNS is SOCKS-only and Firefox-only.
    if (!(isFirefox && this.isSocks)) return nothing;
    return html`
      ${this.section('Advanced')}
      <label class="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          class="accent-accent"
          .checked=${this.proxy.proxyDNS}
          @change=${(e: Event) => this.setField('proxyDNS', (e.target as HTMLInputElement).checked)}
        />
        <span>Proxy DNS through SOCKS</span>
      </label>
    `;
  }

  // --- small render helpers ------------------------------------------------

  private section(label: string) {
    return html`<h3 class="text-xs font-semibold uppercase tracking-wide text-faint">${label}</h3>`;
  }

  private textField(
    label: string,
    value: string,
    onInput: (v: string) => void,
    opts: {
      placeholder?: string;
      invalid?: boolean;
      maxlength?: number;
      autocomplete?: string;
      onBlur?: () => void;
    } = {},
  ) {
    return html`
      <label class="block">
        <span class="block text-xs text-muted mb-1">${label}</span>
        <input
          type="text"
          class="w-full bg-page border rounded px-2 py-1.5 text-sm focus:border-accent outline-none ${opts.invalid ? 'border-danger/60' : 'border-border-strong'}"
          placeholder=${opts.placeholder ?? ''}
          maxlength=${opts.maxlength ?? nothing}
          autocomplete=${opts.autocomplete ?? nothing}
          .value=${value}
          @input=${(e: Event) => onInput((e.target as HTMLInputElement).value)}
          @blur=${() => opts.onBlur?.()}
        />
      </label>
    `;
  }

  private selectField<T extends string>(
    label: string,
    value: T,
    options: { value: T; label: string }[],
    onChange: (v: string) => void,
  ) {
    return html`
      <label class="block">
        <span class="block text-xs text-muted mb-1">${label}</span>
        <select
          class="w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm focus:border-accent outline-none"
          .value=${value}
          @change=${(e: Event) => onChange((e.target as HTMLSelectElement).value)}
        >
          ${options.map((o) => html`<option value=${o.value} ?selected=${value === o.value}>${o.label}</option>`)}
        </select>
      </label>
    `;
  }

  private iconButton(glyph: TemplateResult, title: string, onClick: () => void, disabled = false) {
    return html`
      <button
        type="button"
        class="shrink-0 p-1 rounded text-faint enabled:hover:text-fg enabled:hover:bg-elevated disabled:opacity-30"
        title=${title}
        ?disabled=${disabled}
        @click=${(e: Event) => {
          e.stopPropagation();
          onClick();
        }}
      >
        ${glyph}
      </button>
    `;
  }

  private onSummaryClick = (e: Event) => {
    // <details> would toggle on its own, but we mirror state to `this.open` so
    // the chevron rotation and panel-driven re-renders stay in sync.
    e.preventDefault();
    this.open = !this.open;
  };

  private move(dir: number) {
    this.dispatchEvent(
      new CustomEvent('proxy-move', { detail: { dir }, bubbles: true, composed: true }),
    );
  }

  private dispatchSimple(name: string) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, composed: true }));
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'proxy-card': ProxyCard;
  }
}
