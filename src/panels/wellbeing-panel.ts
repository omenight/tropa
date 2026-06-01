import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { repeat } from 'lit/directives/repeat.js';
import { live } from 'lit/directives/live.js';
import { prefStore, defaultWellbeing, type Pref, type WellbeingConfig } from '../lib/pref';
import { blocksHost, hostOf } from '../engine/wellbeing';
import * as icon from '../lib/icons';

// Wellbeing is an always-on blocklist (declarativeNetRequest, see engine/wellbeing.ts)
// that bites regardless of the active proxy mode. Self-control principle:
// STRENGTHENING is free (you can always add a site or enable it), but WEAKENING
// (disable, edit/remove an existing site, soften the action) is gated behind a
// breathing cooldown - one mindful pause, then editing unlocks for the session.

const COOLDOWN_S = 30; // breathing pause before weakening edits unlock
const PHASE_MS = 4000; // inhale / exhale half-cycle (matches the 8s CSS animation)

interface Row {
  id: number;
  value: string;
  isNew: boolean; // added this session - editable even while locked (it's a strengthen)
}
let rowId = 0;

@customElement('wellbeing-panel')
export class WellbeingPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private cfg: WellbeingConfig = defaultWellbeing();
  @state() private rows: Row[] = [];
  @state() private unlocked = false; // session-only; cleared when the panel unmounts
  @state() private breathe: { remaining: number; phase: 'in' | 'out' } | null = null;

  private saveTimer?: ReturnType<typeof setInterval>;
  private tick?: ReturnType<typeof setInterval>;
  private phaseTimer?: ReturnType<typeof setInterval>;

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
    this.cfg = { ...defaultWellbeing(), ...(this.pref.wellbeing ?? {}) };
    this.rows = this.cfg.patterns.map((v) => ({ id: ++rowId, value: v, isNew: false }));
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this.saveTimer);
    this.clearBreathe();
  }

  private get locked(): boolean {
    return this.cfg.enabled && !this.unlocked;
  }
  private get editable(): boolean {
    return !this.cfg.enabled || this.unlocked;
  }
  private rowEditable(r: Row): boolean {
    return this.editable || r.isNew;
  }

  private async save() {
    if (!this.pref) return;
    this.pref = { ...this.pref, wellbeing: this.cfg };
    await prefStore.setValue(this.pref);
  }

  // --- enable / lock -------------------------------------------------------

  private enable() {
    this.cfg = { ...this.cfg, enabled: true };
    this.unlocked = false; // enabling re-locks
    void this.save();
  }

  private disable() {
    // only reachable once unlocked
    this.cfg = { ...this.cfg, enabled: false };
    this.unlocked = false;
    void this.save();
  }

  // --- blocklist rows ------------------------------------------------------

  private addEntry() {
    this.rows = [{ id: ++rowId, value: '', isNew: true }, ...this.rows];
    this.updateComplete.then(() => this.querySelector<HTMLInputElement>('.wb-entry')?.focus());
  }

  private updateEntry(id: number, value: string) {
    const r = this.rows.find((x) => x.id === id);
    if (!r) return;
    r.value = value;
    this.requestUpdate();
    this.scheduleCommit();
  }

  private removeEntry(id: number) {
    const r = this.rows.find((x) => x.id === id);
    if (!r || !this.editable) return; // removing is a weaken - blocked while locked
    this.rows = this.rows.filter((x) => x.id !== id);
    void this.commit();
  }

  private scheduleCommit() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.commit(), 400);
  }

  private async commit() {
    const seen = new Set<string>();
    const patterns: string[] = [];
    for (const r of this.rows) {
      const v = r.value.trim().toLowerCase();
      if (!v || seen.has(v)) continue;
      seen.add(v);
      patterns.push(v);
    }
    this.cfg = { ...this.cfg, patterns };
    await this.save();
  }

  // --- action / redirect ---------------------------------------------------

  private setAction(action: 'block' | 'redirect') {
    if (!this.editable || action === this.cfg.action) return;
    this.cfg = { ...this.cfg, action };
    void this.save();
  }

  private setRedirectUrl(redirectUrl: string) {
    this.cfg = { ...this.cfg, redirectUrl };
    void this.save();
  }

  // --- breathing cooldown --------------------------------------------------

  private startBreathe() {
    this.breathe = { remaining: COOLDOWN_S, phase: 'in' };
    this.tick = setInterval(() => {
      if (!this.breathe) return;
      const remaining = this.breathe.remaining - 1;
      if (remaining <= 0) {
        this.clearBreathe();
        this.unlocked = true; // pause served - weakening edits now allowed
        return;
      }
      this.breathe = { ...this.breathe, remaining };
    }, 1000);
    this.phaseTimer = setInterval(() => {
      if (!this.breathe) return;
      this.breathe = { ...this.breathe, phase: this.breathe.phase === 'in' ? 'out' : 'in' };
    }, PHASE_MS);
  }

  private cancelBreathe() {
    this.clearBreathe();
  }

  private clearBreathe() {
    clearInterval(this.tick);
    clearInterval(this.phaseTimer);
    this.tick = undefined;
    this.phaseTimer = undefined;
    this.breathe = null;
  }

  // --- render --------------------------------------------------------------

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    return html`
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 min-h-9">
          <h1 class="text-xl font-medium">Wellbeing</h1>
          ${this.renderHeaderControl()}
        </div>

        <p class="text-sm text-muted leading-relaxed">
          The sites that pull you off course - always
          ${this.cfg.action === 'redirect' ? 'redirected' : 'blocked'}, in every proxy mode, even
          when the proxy is Off. Add what you want to keep yourself away from. You can always add
          more; loosening this asks you to breathe first.
        </p>

        ${this.renderActionCard()} ${this.renderListCard()}

        <p class="text-xs text-faint">
          Blocking is enforced by the browser (declarativeNetRequest), so it keeps working even when
          Tropa is idle. Whole pages only - this is a site blocker, not an ad blocker.
        </p>
      </div>
      ${this.breathe ? this.renderBreathe() : nothing}
    `;
  }

  private renderHeaderControl() {
    if (!this.cfg.enabled) {
      return html`<button class=${BTN_PRIMARY} @click=${this.enable}>Turn on</button>`;
    }
    if (this.locked) {
      return html`
        <div class="flex items-center gap-2">
          <span class=${BADGE_ON}>Active</span>
          <button class=${BTN} @click=${this.startBreathe}>Unlock to edit</button>
        </div>
      `;
    }
    return html`
      <div class="flex items-center gap-2">
        <span class=${BADGE_EDIT}>Editing</span>
        <button class=${BTN} @click=${() => (this.unlocked = false)}>Lock</button>
        <button class=${DANGER} @click=${this.disable}>Turn off</button>
      </div>
    `;
  }

  private renderActionCard() {
    const ro = !this.editable;
    const url = this.cfg.redirectUrl.trim();
    const badUrl = this.cfg.action === 'redirect' && url !== '' && !/^https?:\/\/\S+/i.test(url);
    // Sanity check: the redirect target must not itself be in the blocklist, or
    // it would loop. The engine already skips that rule; warn so it's not silent.
    const redirectHost = this.cfg.action === 'redirect' && !badUrl ? hostOf(url) : '';
    const conflicts = redirectHost
      ? this.cfg.patterns.filter((p) => blocksHost(p, redirectHost))
      : [];
    // entries that block the target via something other than its exact host
    // (e.g. a parent domain) - worth naming; an exact match would just repeat.
    const via = conflicts.filter((c) => c.trim().toLowerCase() !== redirectHost);
    return this.card(
      'When a site is hit',
      'Block it outright, or send it somewhere else (a calm page, your task board, anything).',
      html`
        <div class="space-y-3">
          <div class="flex gap-2">
            ${this.actionButton('block', 'Block', ro)}
            ${this.actionButton('redirect', 'Redirect to...', ro)}
          </div>
          ${this.cfg.action === 'redirect'
            ? html`
                <div class="space-y-1">
                  <input
                    type="url"
                    ?disabled=${ro}
                    class="w-full max-w-md bg-page border rounded px-2 py-1.5 text-sm font-mono outline-none focus:border-accent disabled:opacity-50 ${badUrl
                      ? 'border-danger'
                      : 'border-border-strong'}"
                    placeholder="https://example.com"
                    .value=${live(this.cfg.redirectUrl)}
                    @input=${(e: Event) => this.setRedirectUrl((e.target as HTMLInputElement).value)}
                  />
                  ${badUrl
                    ? html`<p class="text-xs text-warn">
                        Needs a full http(s) URL - until then, matching sites are just blocked.
                      </p>`
                    : conflicts.length
                      ? html`<p class="text-xs text-warn">
                          ${icon.alertTriangle(12)} The redirect target
                          <span class="font-mono">${redirectHost}</span> is also blocked${via.length
                            ? html` (via <span class="font-mono">${via.join(', ')}</span>)`
                            : ''} - it stays reachable so the page can't loop. Remove it from the
                          list or pick another target.
                        </p>`
                      : nothing}
                </div>
              `
            : nothing}
        </div>
      `,
    );
  }

  private actionButton(value: 'block' | 'redirect', label: string, ro: boolean) {
    const on = this.cfg.action === value;
    return html`
      <button
        ?disabled=${ro}
        class="text-sm rounded-md px-3 py-1.5 border disabled:opacity-50 ${on
          ? 'border-accent bg-accent/10 text-fg'
          : 'border-border-strong text-muted hover:border-border-hover'}"
        @click=${() => this.setAction(value)}
      >
        ${label}
      </button>
    `;
  }

  private renderListCard() {
    return this.card(
      'Blocked sites',
      html`Just the domain - <code class=${CODE}>reddit.com</code> covers its subdomains too. One
      per row.`,
      html`
        ${this.rows.length === 0
          ? html`<p class="text-xs text-faint">No sites yet.</p>`
          : html`<div class="space-y-1.5">
              ${repeat(this.rows, (r) => r.id, (r) => this.renderEntry(r))}
            </div>`}
        ${this.locked
          ? html`<p class="mt-2 text-xs text-faint">
              Active - you can add sites, but changing or removing one needs an unlock.
            </p>`
          : nothing}
      `,
      html`<button class=${ADD} @click=${this.addEntry}>${icon.plus(14)} Add entry</button>`,
    );
  }

  private renderEntry(r: Row) {
    const inputEditable = this.rowEditable(r); // typeable when off, or a brand-new row being added
    const removable = this.editable; // removing is a weaken - only when off or unlocked
    return html`
      <div class="flex items-center gap-2">
        <input
          type="text"
          ?disabled=${!inputEditable}
          class="wb-entry flex-1 min-w-0 bg-page border border-border-strong rounded px-2 py-1.5 text-sm font-mono outline-none focus:border-accent disabled:opacity-60"
          placeholder="reddit.com"
          .value=${live(r.value)}
          @input=${(e: Event) => this.updateEntry(r.id, (e.target as HTMLInputElement).value)}
        />
        ${removable
          ? html`<button
              class="shrink-0 text-faint hover:text-danger p-1"
              title="Remove"
              @click=${() => this.removeEntry(r.id)}
            >
              ${icon.x(14)}
            </button>`
          : html`<span class="shrink-0 w-6"></span>`}
      </div>
    `;
  }

  private renderBreathe() {
    const b = this.breathe!;
    return html`
      <div
        class="fixed inset-0 z-50 flex flex-col items-center justify-center gap-10 bg-page/92 backdrop-blur-sm"
      >
        <div class="flex items-center justify-center w-52 h-52">
          <div
            class="w-44 h-44 rounded-full bg-accent/15 border border-accent/40 animate-breathe"
          ></div>
        </div>
        <div class="text-center space-y-1">
          <p class="text-xl text-fg">${b.phase === 'in' ? 'Breathe in' : 'Breathe out'}</p>
          <p class="text-sm text-muted">Take a moment. Editing unlocks in ${b.remaining}s.</p>
        </div>
        <button class=${BTN} @click=${this.cancelBreathe}>Cancel</button>
      </div>
    `;
  }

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
}

const BTN =
  'inline-flex items-center leading-none text-sm rounded-md px-3 h-8 border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';
const BTN_PRIMARY =
  'inline-flex items-center gap-1.5 leading-none text-sm rounded-md px-3 h-8 border border-accent bg-accent/10 hover:bg-accent/20 text-fg';
const DANGER =
  'inline-flex items-center leading-none text-sm rounded-md px-3 h-8 border border-danger/40 text-danger hover:bg-danger/10';
const ADD =
  'inline-flex items-center gap-1 leading-none shrink-0 text-xs px-2 py-1 rounded border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';
const BADGE_ON =
  'text-xs rounded px-2 py-0.5 border border-accent/40 bg-accent/10 text-accent uppercase tracking-wide';
const BADGE_EDIT =
  'text-xs rounded px-2 py-0.5 border border-warn/40 bg-warn/10 text-warn uppercase tracking-wide';
const CODE = 'px-1 py-0.5 rounded bg-elevated text-fg';

declare global {
  interface HTMLElementTagNameMap {
    'wellbeing-panel': WellbeingPanel;
  }
}
