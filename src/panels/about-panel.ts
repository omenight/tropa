import { LitElement, html } from 'lit';
import { customElement } from 'lit/decorators.js';
import * as icon from '../lib/icons';

const REPO = 'https://github.com/omenight/tropa';

@customElement('about-panel')
export class AboutPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  private version = browser.runtime.getManifest().version;

  render() {
    return html`
      <div class="space-y-4">
        <div class="flex items-center min-h-9">
          <h1 class="text-xl font-medium">About</h1>
        </div>

        <section class="border border-border rounded-lg p-4 space-y-3 bg-surface/40">
          <div class="flex items-center gap-3">
            <span class="text-accent">${icon.logo(36)}</span>
            <div>
              <h2 class="text-base font-medium text-fg">Tropa</h2>
              <p class="text-xs text-faint mt-0.5">Version ${this.version}</p>
            </div>
          </div>

          <p class="text-sm text-muted leading-relaxed">
            A modern proxy switcher for Firefox and Chromium browsers.
          </p>

          <div class="flex flex-wrap gap-x-5 gap-y-1 text-sm">
            ${this.link('Source code', REPO)}
            ${this.link('License (GPL v2)', `${REPO}/blob/main/LICENSE`)}
          </div>

          <p class="text-xs text-faint leading-relaxed pt-1 border-t border-border">
            Tropa is an independent redesign based on FoxyProxy, released under the GNU General
            Public License v2.
          </p>
        </section>
      </div>
    `;
  }

  private link(label: string, href: string) {
    return html`<a
      href=${href}
      target="_blank"
      rel="noreferrer"
      class="text-accent hover:underline"
      >${label}</a
    >`;
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'about-panel': AboutPanel;
  }
}
