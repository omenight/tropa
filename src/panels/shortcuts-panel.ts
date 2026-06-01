import { LitElement, html, nothing } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { prefStore, proxyLabel, type Pref } from '../lib/pref';
import { isFirefox } from '../lib/browser-detect';

interface CommandMeta {
  id: string;
  label: string;
  target?: boolean; // needs a proxy assigned (pref.commands[id] = host:port)
  firefox?: boolean; // Firefox only
}

// Mirrors the commands handled in src/engine/commands.ts.
const COMMANDS: CommandMeta[] = [
  { id: 'proxyByPatterns', label: 'Use proxy by patterns' },
  { id: 'disable', label: 'Turn the proxy off' },
  { id: 'setProxy', label: 'Use a specific proxy', target: true },
  { id: 'includeHost', label: 'Route this site through', target: true },
  { id: 'excludeHost', label: 'Exclude this site from', target: true },
  { id: 'setTabProxy', label: 'Set this tab to', target: true, firefox: true },
  { id: 'unsetTabProxy', label: 'Clear this tab proxy', firefox: true },
];

@customElement('shortcuts-panel')
export class ShortcutsPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  @state() private shortcuts: Record<string, string> = {};

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
    try {
      const all = await browser.commands.getAll();
      this.shortcuts = Object.fromEntries(all.map((c) => [c.name ?? '', c.shortcut ?? '']));
    } catch {
      this.shortcuts = {};
    }
  }

  private async setTarget(id: string, host: string) {
    if (!this.pref) return;
    this.pref = { ...this.pref, commands: { ...this.pref.commands, [id]: host } };
    await prefStore.setValue(this.pref);
  }

  // Firefox 137+ has commands.openShortcutSettings(); otherwise open the page
  // where shortcuts are managed.
  private openShortcuts() {
    const cmds = browser.commands as unknown as { openShortcutSettings?: () => void };
    if (typeof cmds.openShortcutSettings === 'function') {
      cmds.openShortcutSettings();
      return;
    }
    const url = isFirefox ? 'about:addons' : 'chrome://extensions/shortcuts';
    browser.tabs.create({ url } as Browser.tabs.CreateProperties);
  }

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    const commands = COMMANDS.filter((c) => !c.firefox || isFirefox);
    return html`
      <div class="space-y-4">
        <div class="flex items-center justify-between gap-3 min-h-9">
          <h1 class="text-xl font-medium">Shortcuts</h1>
          <button type="button" class=${BTN} @click=${this.openShortcuts}>Set keys...</button>
        </div>

        <p class="text-xs text-muted leading-relaxed">
          Assign a key to each action in your browser's shortcut settings (the
          <span class="text-fg">Set keys</span> button), then choose the proxy for the
          actions that use one.
        </p>

        <div class="space-y-2">${commands.map((c) => this.renderCard(c))}</div>
      </div>
    `;
  }

  private renderCard(c: CommandMeta) {
    const key = this.shortcuts[c.id];
    return html`
      <div class="border border-border rounded-lg bg-surface/40 p-3 space-y-2.5">
        <div class="flex items-center justify-between gap-3">
          <span class="text-sm text-fg">${c.label}</span>
          <kbd
            class="shrink-0 text-xs font-mono px-2 py-1 rounded border ${key
              ? 'border-border-strong bg-page text-muted'
              : 'border-dashed border-border-strong text-faint'}"
          >
            ${key || 'No key'}
          </kbd>
        </div>
        ${c.target ? this.renderPicker(c.id) : nothing}
      </div>
    `;
  }

  private renderPicker(id: string) {
    const pref = this.pref!;
    const proxies = pref.data.filter((p) => p.active && p.type !== 'pac' && p.hostname);
    const current = pref.commands[id] || '';
    return html`
      <label class="flex items-center gap-2 text-xs text-muted">
        <span class="shrink-0">Proxy</span>
        <select
          class="flex-1 min-w-0 bg-page border border-border-strong rounded px-2 py-1 text-xs outline-none focus:border-accent"
          .value=${current}
          @change=${(e: Event) => this.setTarget(id, (e.target as HTMLSelectElement).value)}
        >
          <option value="">Not set</option>
          ${proxies.map((p) => {
            const key = `${p.hostname}:${p.port}`;
            return html`<option value=${key} ?selected=${key === current}>${proxyLabel(p)}</option>`;
          })}
        </select>
      </label>
    `;
  }
}

const BTN =
  'inline-flex items-center text-sm leading-none rounded-md px-3 py-1.5 border border-border-strong hover:border-border-hover hover:bg-elevated text-fg';

declare global {
  interface HTMLElementTagNameMap {
    'shortcuts-panel': ShortcutsPanel;
  }
}
