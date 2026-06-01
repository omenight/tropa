import { LitElement, html, nothing, type TemplateResult, type SVGTemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import {
  prefStore,
  defaultAppearance,
  type Pref,
  type AppearanceConfig,
  type ThemeChoice,
  type FontChoice,
} from '../lib/pref';
import * as icon from '../lib/icons';

// Appearance: theme, UI font, plus the toolbar popup's display options. The
// accent colour is fixed (azure) and not exposed here. boot-appearance.ts
// watches the pref and applies changes live, so this panel only writes - it
// never touches documentElement itself.
@customElement('appearance-panel')
export class AppearancePanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
  }

  private get appearance(): AppearanceConfig {
    return this.pref?.appearance ?? defaultAppearance();
  }

  private async patch(p: Partial<Pref>) {
    if (!this.pref) return;
    this.pref = { ...this.pref, ...p };
    await prefStore.setValue(this.pref);
  }

  private patchAppearance(p: Partial<AppearanceConfig>) {
    return this.patch({ appearance: { ...this.appearance, ...p } });
  }

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    const p = this.pref;
    const a = this.appearance;

    return html`
      <div class="space-y-4">
        <div class="flex items-center min-h-9">
          <h1 class="text-xl font-medium">Appearance</h1>
        </div>

        ${this.section(
          'Theme',
          'Match your system, or pick light or dark.',
          this.segmented<ThemeChoice>(a.theme, (v) => this.patchAppearance({ theme: v }), [
            { value: 'system', label: 'System', icon: icon.monitor },
            { value: 'light', label: 'Light', icon: icon.sun },
            { value: 'dark', label: 'Dark', icon: icon.moon },
          ]),
        )}

        ${this.section(
          'Font',
          'JetBrains Mono ships with Tropa; the system options use your OS fonts for a more native feel.',
          this.segmented<FontChoice>(a.font, (v) => this.patchAppearance({ font: v }), [
            { value: 'mono', label: 'JetBrains Mono' },
            { value: 'system', label: 'System' },
            { value: 'system-mono', label: 'System Mono' },
          ]),
        )}

        <section class="border border-border rounded-lg p-4 space-y-3 bg-surface/40">
          <div>
            <h2 class="text-sm font-medium text-fg">Popup</h2>
            <p class="mt-1 text-xs text-muted leading-relaxed">Control what the toolbar popup shows.</p>
          </div>
          ${this.toggle(
            'Show the "this site" card',
            'The per-site section at the top of the popup (route this site, stop proxying it, etc.).',
            p.popupSiteCard !== false,
            (v) => this.patch({ popupSiteCard: v }),
          )}
          ${this.toggle(
            'Show the detected exit IP',
            'Each proxy shows its real exit IP (from Verify) instead of the configured server address.',
            p.showExitIp !== false,
            (v) => this.patch({ showExitIp: v }),
          )}
        </section>
      </div>
    `;
  }

  private section(title: string, desc: string, body: TemplateResult) {
    return html`
      <section class="border border-border rounded-lg p-4 space-y-3 bg-surface/40">
        <div>
          <h2 class="text-sm font-medium text-fg">${title}</h2>
          <p class="mt-1 text-xs text-muted leading-relaxed">${desc}</p>
        </div>
        ${body}
      </section>
    `;
  }

  private segmented<T extends string>(
    current: T,
    onPick: (v: T) => void,
    options: { value: T; label: string; icon?: (s?: number) => SVGTemplateResult }[],
  ) {
    return html`
      <div class="inline-flex flex-wrap gap-0.5 rounded-lg border border-border bg-surface p-0.5">
        ${options.map((o) => {
          const active = o.value === current;
          return html`
            <button
              type="button"
              @click=${() => onPick(o.value)}
              class="inline-flex items-center gap-1.5 rounded-md px-3 h-8 text-sm ${active
                ? 'bg-accent text-accent-fg font-medium'
                : 'text-muted hover:text-fg hover:bg-elevated'}"
            >
              ${o.icon ? o.icon(15) : nothing}<span>${o.label}</span>
            </button>
          `;
        })}
      </div>
    `;
  }

  private toggle(title: string, desc: string, checked: boolean, onChange: (v: boolean) => void) {
    return html`
      <label class="flex items-start gap-2 text-sm cursor-pointer">
        <input
          type="checkbox"
          class="accent-accent mt-0.5"
          .checked=${checked}
          @change=${(e: Event) => onChange((e.target as HTMLInputElement).checked)}
        />
        <span>
          <span class="text-fg">${title}</span>
          <span class="block text-xs text-faint mt-0.5">${desc}</span>
        </span>
      </label>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'appearance-panel': AppearancePanel;
  }
}
