import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { prefStore, proxyLabel, type Pref } from '../lib/pref';
import { evaluateSite } from '../lib/site-match';
import { Pattern } from '../engine/pattern.js';
import { PATTERN_TYPES, PATTERN_TYPE_HELP } from '../lib/pattern-types';
import * as icon from '../lib/icons';

// Add a scheme so the matchers (which test full URLs) have something to chew on.
function normalizeUrl(input: string): string {
  const v = input.trim();
  if (!v) return '';
  return /^[a-z]+:\/\//i.test(v) ? v : 'https://' + v;
}

@customElement('tester-panel')
export class TesterPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;

  @state() private url = ''; // URL routing tester
  @state() private pattern = ''; // pattern tester: pattern text
  @state() private ptype = 'wildcard';
  @state() private purl = ''; // pattern tester: test URL

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
  }

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    return html`
      <div class="space-y-4">
        <div class="flex items-center min-h-9">
          <h1 class="text-xl font-medium">Tester</h1>
        </div>
        ${this.renderRoutingTester()}
        ${this.renderPatternTester()}
      </div>
    `;
  }

  // --- URL routing tester (against the live config) ------------------------

  private renderRoutingTester() {
    const url = normalizeUrl(this.url);
    return html`
      <section class=${CARD}>
        <div>
          <h2 class="text-sm font-medium text-fg">URL routing</h2>
          <p class="mt-1 text-xs text-muted leading-relaxed">
            Enter a URL to see which proxy your current rules would send it through.
          </p>
        </div>
        <input
          type="text"
          class=${INPUT}
          placeholder="example.com/path"
          .value=${this.url}
          @input=${(e: Event) => (this.url = (e.target as HTMLInputElement).value)}
        />
        ${url ? this.routingResult(url) : nothing}
      </section>
    `;
  }

  private routingResult(url: string) {
    const s = evaluateSite(this.pref!, url);
    let routed = false;
    let text: TemplateResult | string = '';
    switch (s.kind) {
      case 'matched':
        routed = true;
        text = html`Routed through <span class="text-fg">${proxyLabel(s.proxy)}</span> (Include rule match).`;
        break;
      case 'single':
        routed = true;
        text = html`Routed through <span class="text-fg">${proxyLabel(s.proxy)}</span> (single-proxy mode).`;
        break;
      case 'excluded':
        text = html`Excluded from <span class="text-fg">${proxyLabel(s.proxy)}</span> - goes direct.`;
        break;
      case 'passthrough':
        text = 'Bypassed (passthrough) - goes direct.';
        break;
      case 'unmatched':
        text = 'No pattern matches - goes direct.';
        break;
      case 'off':
        text = 'Proxying is off - goes direct.';
        break;
      case 'pac':
        text = 'Handled by a PAC script - cannot be evaluated here.';
        break;
    }
    return html`
      <div class="flex items-center gap-2 text-sm rounded-md px-3 py-2 ${routed
        ? 'bg-success/10 text-success'
        : 'bg-elevated/60 text-muted'}">
        <span class="shrink-0">${routed ? icon.check(16) : icon.globe(16)}</span>
        <span>${text}</span>
      </div>
    `;
  }

  // --- single-pattern tester ----------------------------------------------

  private renderPatternTester() {
    const pattern = this.pattern.trim();
    const valid = pattern ? Pattern.validate(pattern, this.ptype, false) : undefined;
    const compiled = pattern && valid ? Pattern.get(pattern, this.ptype) : '';

    let matches: boolean | null = null;
    const testUrl = normalizeUrl(this.purl);
    if (compiled && testUrl) {
      try {
        matches = new RegExp(compiled, 'i').test(testUrl);
      } catch {
        matches = null;
      }
    }

    return html`
      <section class=${CARD}>
        <div>
          <h2 class="text-sm font-medium text-fg">Pattern tester</h2>
          <p class="mt-1 text-xs text-muted leading-relaxed">
            Check a single pattern against a URL, and see the regex it compiles to.
          </p>
        </div>

        <div class="flex items-center gap-2">
          <input
            type="text"
            class="${INPUT} flex-1"
            placeholder="*.example.com/*"
            .value=${this.pattern}
            @input=${(e: Event) => (this.pattern = (e.target as HTMLInputElement).value)}
          />
          <select
            class="shrink-0 bg-page border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
            .value=${this.ptype}
            @change=${(e: Event) => (this.ptype = (e.target as HTMLSelectElement).value)}
          >
            ${PATTERN_TYPES.map((t) => html`<option value=${t.value} ?selected=${t.value === this.ptype}>${t.label}</option>`)}
          </select>
          <span class="shrink-0 text-faint" title=${PATTERN_TYPE_HELP}>${icon.info(15)}</span>
        </div>

        ${pattern && !valid
          ? html`<p class="text-xs text-warn">Not a valid ${this.ptype} pattern.</p>`
          : compiled
            ? html`<p class="text-xs text-faint">Regex: <code class=${CODE}>${compiled}</code></p>`
            : nothing}

        <input
          type="text"
          class=${INPUT}
          placeholder="https://www.example.com/ (test URL)"
          .value=${this.purl}
          @input=${(e: Event) => (this.purl = (e.target as HTMLInputElement).value)}
        />

        ${matches === null
          ? nothing
          : html`
              <div class="flex items-center gap-2 text-sm rounded-md px-3 py-2 ${matches
                ? 'bg-success/10 text-success'
                : 'bg-elevated/60 text-muted'}">
                <span class="shrink-0">${matches ? icon.check(16) : icon.x(16)}</span>
                <span>${matches ? 'Matches this URL.' : 'No match.'}</span>
              </div>
            `}
      </section>
    `;
  }
}

const CARD = 'border border-border rounded-lg p-4 space-y-3 bg-surface/40';
const INPUT =
  'w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm font-mono outline-none focus:border-accent';
const CODE = 'px-1 py-0.5 rounded bg-elevated text-fg break-all';

declare global {
  interface HTMLElementTagNameMap {
    'tester-panel': TesterPanel;
  }
}
