import { LitElement, html, nothing } from 'lit';
import { customElement, property, state } from 'lit/decorators.js';
import * as icon from '../lib/icons';

// Reusable collapsible "hint" card: info icon + label + a rotating chevron
// affordance. Collapsed by default; remembers its open state in localStorage
// under `storage-key`. Content is passed via the `body` property (light DOM, so
// there's no <slot>).
@customElement('collapsible-hint')
export class CollapsibleHint extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @property() label = '';
  @property({ attribute: 'storage-key' }) storageKey = '';
  @property({ attribute: false }) body: unknown = nothing;

  @state() private open = false;

  connectedCallback() {
    super.connectedCallback();
    // Custom elements default to display:inline, so the parent's space-y margins
    // would be ignored and the card would sit flush against its neighbours.
    this.classList.add('block');
    this.open = !!this.storageKey && localStorage.getItem(this.storageKey) === 'true';
  }

  private onToggle(e: Event) {
    this.open = (e.target as HTMLDetailsElement).open;
    if (this.storageKey) localStorage.setItem(this.storageKey, String(this.open));
  }

  render() {
    return html`
      <details
        class="border border-border rounded-lg bg-surface/40 overflow-hidden"
        ?open=${this.open}
        @toggle=${this.onToggle}
      >
        <summary
          class="flex items-center gap-3 px-4 min-h-9 cursor-pointer select-none text-sm leading-none text-muted hover:bg-surface/60 [&::-webkit-details-marker]:hidden"
        >
          <span class="inline-flex text-faint">${icon.info(16)}</span>
          ${this.label}
          <span
            class="ml-auto inline-flex text-faint transition-transform ${this.open ? 'rotate-90' : ''}"
          >
            ${icon.chevronRight(16)}
          </span>
        </summary>
        <div
          class="px-4 pt-2 pb-3 text-xs text-muted leading-relaxed border-t border-border"
        >
          ${this.body}
        </div>
      </details>
    `;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'collapsible-hint': CollapsibleHint;
  }
}
