import { LitElement, html, nothing, type SVGTemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { isFirefox } from '../../lib/browser-detect';
import * as icon from '../../lib/icons';
import '../../panels/proxies-panel';
import '../../panels/routing-panel';
import '../../panels/wellbeing-panel';
import '../../panels/network-panel';
import '../../panels/appearance-panel';
import '../../panels/shortcuts-panel';
import '../../panels/logs-panel';
import '../../panels/data-panel';
import '../../panels/tester-panel';
import '../../panels/about-panel';

interface NavItem {
  id: string;
  label: string;
  icon: (size?: number) => SVGTemplateResult;
  group: number; // separators are drawn between adjacent items of different groups
  firefoxOnly?: boolean;
  ready?: boolean;
}

// Grouped: traffic (how requests are handled) -> browser-level settings ->
// diagnostics -> app data. Proxies stays the landing panel; Logs is Firefox-only.
const NAV: NavItem[] = [
  { id: 'proxies', label: 'Proxies', icon: icon.server, group: 0, ready: true },
  { id: 'routing', label: 'Routing', icon: icon.route, group: 0, ready: true },
  { id: 'wellbeing', label: 'Wellbeing', icon: icon.leaf, group: 0, ready: true },
  { id: 'network', label: 'Network', icon: icon.network, group: 1, ready: true },
  { id: 'appearance', label: 'Appearance', icon: icon.palette, group: 1, ready: true },
  { id: 'shortcuts', label: 'Shortcuts', icon: icon.keyboard, group: 1, ready: true },
  { id: 'tester', label: 'Tester', icon: icon.flaskConical, group: 2, ready: true },
  { id: 'logs', label: 'Logs', icon: icon.scrollText, group: 2, firefoxOnly: true, ready: true },
  { id: 'data', label: 'Data', icon: icon.database, group: 3, ready: true },
  { id: 'about', label: 'About', icon: icon.info, group: 3, ready: true },
];

@customElement('options-app')
export class OptionsApp extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private route = this.currentRoute();

  private onHashChange = () => (this.route = this.currentRoute());

  connectedCallback() {
    super.connectedCallback();
    window.addEventListener('hashchange', this.onHashChange);
  }

  disconnectedCallback() {
    super.disconnectedCallback();
    window.removeEventListener('hashchange', this.onHashChange);
  }

  // Hash format: #panel or #panel/subsection (deep links from popup). We only
  // route on the panel segment here; subsections are a panel concern (TODO 3).
  private currentRoute(): string {
    const id = location.hash.replace(/^#/, '').split('/')[0];
    // this.items already drops Firefox-only panels on Chromium, so #logs there
    // falls back to the default instead of rendering a dead panel.
    return this.items.some((n) => n.id === id) ? id! : 'proxies';
  }

  private get items() {
    return NAV.filter((n) => !n.firefoxOnly || isFirefox);
  }

  render() {
    return html`
      <div class="flex min-h-screen">
        <nav class="w-48 shrink-0 border-r border-border px-3 py-6">
          <div class="flex items-center gap-2 px-2 mb-6 text-base font-semibold">
            <span class="text-accent">${icon.logo(20)}</span>
            <span>Tropa</span>
          </div>
          <ul class="space-y-0.5">
            ${this.items.map((item, i, all) => {
              const sep =
                i > 0 && all[i - 1]!.group !== item.group
                  ? html`<li role="separator" class="mx-3 my-2 border-t border-border"></li>`
                  : nothing;
              return html`${sep}${this.renderNavItem(item)}`;
            })}
          </ul>
        </nav>
        <main class="flex-1 min-w-0 px-8 py-6">
          <div class="mx-auto max-w-2xl">${this.renderPanel()}</div>
        </main>
      </div>
    `;
  }

  private renderNavItem(item: NavItem) {
    const active = item.id === this.route;
    return html`
      <li>
        <a
          href="#${item.id}"
          class="flex items-center gap-2.5 rounded-md px-3 py-2 text-sm ${active
            ? 'bg-elevated text-fg font-medium'
            : 'text-muted hover:text-fg hover:bg-surface'}"
        >
          <span class=${active ? 'text-fg' : 'text-faint'}>${item.icon(16)}</span>
          <span>${item.label}</span>
        </a>
      </li>
    `;
  }

  private renderPanel() {
    switch (this.route) {
      case 'proxies':
        return html`<proxies-panel></proxies-panel>`;
      case 'routing':
        return html`<routing-panel></routing-panel>`;
      case 'wellbeing':
        return html`<wellbeing-panel></wellbeing-panel>`;
      case 'network':
        return html`<network-panel></network-panel>`;
      case 'appearance':
        return html`<appearance-panel></appearance-panel>`;
      case 'shortcuts':
        return html`<shortcuts-panel></shortcuts-panel>`;
      case 'logs':
        return html`<logs-panel></logs-panel>`;
      case 'data':
        return html`<data-panel></data-panel>`;
      case 'tester':
        return html`<tester-panel></tester-panel>`;
      case 'about':
        return html`<about-panel></about-panel>`;
      default: {
        const label = NAV.find((n) => n.id === this.route)?.label ?? this.route;
        return html`
          <h1 class="text-xl font-medium">${label}</h1>
          <p class="mt-2 text-sm text-faint">This panel is not built yet.</p>
        `;
      }
    }
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'options-app': OptionsApp;
  }
}
