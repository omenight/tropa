import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  prefStore,
  defaultPref,
  newProxy,
  normaliseMode,
  migratePassthrough,
  type Pref,
  type ProxyEntry,
  type Pattern,
} from '../lib/pref';
import { migrateMatchPatterns } from '../lib/migrate';
import * as icon from '../lib/icons';

// Tropa's storage shape is byte-compatible with FoxyProxy v9 exports, so a v9
// JSON imports directly. We also accept a bare proxy array (some exports are
// just `data`). Older FoxyProxy formats are intentionally unsupported (migrate.js
// was dropped); export from FP v9 first.

@customElement('data-panel')
export class DataPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private note = '';
  @state() private error = '';

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
  }

  // --- export --------------------------------------------------------------

  private exportData() {
    if (!this.pref) return;
    const blob = new Blob([JSON.stringify(this.pref, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tropa-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.flash('Backup downloaded.');
  }

  // --- import --------------------------------------------------------------

  private async onFile(e: Event) {
    const input = e.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = ''; // allow re-picking the same file
    if (!file) return;

    this.error = '';
    this.note = '';

    let parsed: unknown;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      this.error = 'Could not read that file - it is not valid JSON.';
      return;
    }

    const incoming = this.coercePref(parsed);
    if (!incoming) {
      this.error = 'Not a Tropa or FoxyProxy v9 export (no proxy list found).';
      return;
    }

    const existing = this.pref?.data.length ?? 0;
    if (
      existing &&
      !confirm(
        `Replace your current ${existing} ${plural(existing, 'proxy', 'proxies')} with ` +
          `${incoming.data.length} from this file?`,
      )
    ) {
      return;
    }

    this.pref = incoming;
    await prefStore.setValue(incoming);
    this.flash(`Imported ${incoming.data.length} ${plural(incoming.data.length, 'proxy', 'proxies')}.`);
  }

  // Normalise an imported blob into a well-formed Pref, or null if it isn't one.
  private coercePref(parsed: unknown): Pref | null {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted import JSON
    let raw: any;
    if (Array.isArray(parsed)) raw = { ...defaultPref, data: parsed };
    else if (parsed && typeof parsed === 'object' && Array.isArray((parsed as { data?: unknown }).data))
      raw = parsed;
    else return null;

    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- untrusted proxy entries
    const data: ProxyEntry[] = (raw.data as any[])
      .filter((p) => p && typeof p === 'object')
      .map((p) => ({
        ...newProxy(),
        ...p,
        include: asPatterns(p.include),
        exclude: asPatterns(p.exclude),
        tabProxy: asPatterns(p.tabProxy),
      }));

    const next: Pref = {
      ...defaultPref,
      ...raw,
      mode: normaliseMode(raw.mode),
      data,
      // never import an enterprise-policy flag from a file
      managed: undefined,
    };
    // fold any legacy "match" patterns (e.g. from a FoxyProxy export) into regex
    migrateMatchPatterns(next);
    // normalise a space-separated passthrough into the one-per-line format
    migratePassthrough(next);
    return next;
  }

  // --- restore -------------------------------------------------------------

  private async restoreDefaults() {
    if (!confirm('Reset all Tropa settings and remove every proxy? This cannot be undone.')) return;
    const fresh = structuredClone(defaultPref);
    this.pref = fresh;
    await prefStore.setValue(fresh);
    this.flash('Settings reset to defaults.');
  }

  // --- sync / auto-backup toggles -----------------------------------------

  private async setFlag(key: 'sync' | 'autoBackup', value: boolean) {
    if (!this.pref) return;
    this.pref = { ...this.pref, [key]: value };
    await prefStore.setValue(this.pref);
    // The background pref watch handles the side effects: Sync.put pushes to
    // storage.sync when sync flips on; Backup.schedule writes a file when
    // autoBackup flips on.
    this.flash(
      key === 'sync'
        ? value
          ? 'Sync enabled - your proxies and settings will sync.'
          : 'Sync disabled.'
        : value
          ? 'Auto-backup enabled.'
          : 'Auto-backup disabled.',
    );
  }

  // --- helpers -------------------------------------------------------------

  private flashTimer?: ReturnType<typeof setTimeout>;
  private flash(message: string) {
    this.error = '';
    this.note = message;
    clearTimeout(this.flashTimer);
    this.flashTimer = setTimeout(() => {
      this.note = '';
    }, 3000);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    clearTimeout(this.flashTimer);
  }

  // --- render --------------------------------------------------------------

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    const pref = this.pref;
    const count = pref.data.length;
    const managed = !!pref.managed;

    return html`
      <div class="space-y-4">
        <div class="flex items-center min-h-9">
          <h1 class="text-xl font-medium">Data</h1>
        </div>

        ${managed
          ? html`<p class="text-sm text-warn flex items-center gap-2">
              ${icon.lock(15)} Managed by your organization - these settings are read-only.
            </p>`
          : nothing}

        ${this.note
          ? html`<p class="text-sm text-success">${this.note}</p>`
          : this.error
            ? html`<p class="text-sm text-warn">${this.error}</p>`
            : nothing}

        ${this.card(
          'Export',
          html`Download all your settings and ${count} ${plural(count, 'proxy', 'proxies')} as a JSON
          backup. The format is compatible with FoxyProxy v9.`,
          html`<button class=${BTN} @click=${this.exportData}>
            ${icon.download(15)} Download backup
          </button>`,
        )}

        ${this.card(
          'Import',
          html`Load proxies and settings from a Tropa or FoxyProxy v9 JSON file. This
          <span class="text-fg">replaces</span> your current configuration.`,
          html`
            <label class="${BTN} ${managed ? 'opacity-50 pointer-events-none' : 'cursor-pointer'}">
              ${icon.upload(15)} Choose file...
              <input
                type="file"
                accept="application/json,.json"
                class="hidden"
                ?disabled=${managed}
                @change=${this.onFile}
              />
            </label>
          `,
        )}

        ${this.card(
          'Sync',
          html`Sync your proxies and settings across the same browser signed in to your
          account (Firefox Sync or Chrome profile sync). Tropa uses your browser's built-in sync -
          there is no Tropa account, and the active mode stays per-device.`,
          this.toggle(
            'Sync with this browser',
            pref.sync === true,
            (v) => this.setFlag('sync', v),
            managed,
          ),
        )}

        ${this.card(
          'Auto-backup',
          html`Keep a rolling JSON backup in your downloads folder
          (<code class=${CODE}>Tropa/tropa-backup.json</code>), rewritten whenever your
          configuration changes.`,
          this.toggle(
            'Back up after every change',
            pref.autoBackup === true,
            (v) => this.setFlag('autoBackup', v),
            managed,
          ),
        )}

        ${this.card(
          'Restore defaults',
          'Remove every proxy and reset all settings to their defaults.',
          html`<button
            class="${DANGER} disabled:opacity-40"
            ?disabled=${managed}
            @click=${this.restoreDefaults}
          >Reset everything</button>`,
        )}
      </div>
    `;
  }

  private card(title: string, body: unknown, action: unknown) {
    return html`
      <section class="border border-border rounded-lg p-4 space-y-3 bg-surface/40">
        <div>
          <h2 class="text-sm font-medium text-fg">${title}</h2>
          <p class="mt-1 text-xs text-muted leading-relaxed">${body}</p>
        </div>
        ${action}
      </section>
    `;
  }

  private toggle(label: string, checked: boolean, onChange: (v: boolean) => void, disabled = false) {
    return html`
      <label class="flex items-center gap-2 text-sm w-fit ${disabled ? 'opacity-50' : 'cursor-pointer'}">
        <input
          type="checkbox"
          class="accent-accent"
          .checked=${checked}
          ?disabled=${disabled}
          @change=${(e: Event) => onChange((e.target as HTMLInputElement).checked)}
        />
        <span class="text-fg">${label}</span>
      </label>
    `;
  }
}

const BTN =
  'inline-flex items-center gap-1.5 leading-none text-sm rounded-md px-3 py-1.5 border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';
const DANGER =
  'inline-flex items-center gap-1.5 text-sm rounded-md px-3 py-1.5 border border-danger/40 text-danger hover:bg-danger/10';
const CODE = 'px-1 py-0.5 rounded bg-elevated text-fg font-mono text-[11px]';

function asPatterns(x: unknown): Pattern[] {
  return Array.isArray(x) ? (x as Pattern[]) : [];
}

function plural(n: number, one: string, many: string): string {
  return n === 1 ? one : many;
}

declare global {
  interface HTMLElementTagNameMap {
    'data-panel': DataPanel;
  }
}
