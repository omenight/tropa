import { LitElement, html, nothing, type TemplateResult } from 'lit';
import { customElement, state } from 'lit/decorators.js';
import { prefStore, type Pref } from '../lib/pref';
import { GEO_PROVIDERS_META, DEFAULT_GEO_PROVIDER } from '../lib/geo-providers';
import { isFirefox } from '../lib/browser-detect';

const AUTO_VERIFY_OPTIONS = [
  { value: 0, label: 'Off' },
  { value: 15, label: 'Every 15 minutes' },
  { value: 30, label: 'Every 30 minutes' },
  { value: 60, label: 'Every hour' },
  { value: 360, label: 'Every 6 hours' },
  { value: 1440, label: 'Once a day' },
];

// browser.privacy.network.webRTCIPHandlingPolicy values, weakest -> strongest.
// Works on Firefox and Chromium. Labels + blurbs are deliberately plain-language;
// the policy value is what the browser actually understands.
const WEBRTC_OPTIONS = [
  {
    value: 'default',
    label: "Off - don't limit",
    desc: 'WebRTC works normally, but a site can still see your real IP even while you are on a proxy.',
  },
  {
    value: 'default_public_interface_only',
    label: 'Hide my local network',
    desc: 'Stops sites from seeing your home/office network addresses. Video and voice calls still work.',
  },
  {
    value: 'disable_non_proxied_udp',
    label: 'Only allow it through the proxy',
    desc: 'Strongest. Blocks any WebRTC that would skip the proxy, so nothing leaks - but it can break some video calls.',
  },
];

// privacy is an optional permission and absent from WXT's base types until
// granted; reach it through a narrow cast.
interface PrivacyApi {
  network: {
    webRTCIPHandlingPolicy: {
      get(details: object): Promise<{ value: string }>;
      set(details: { value: string }): Promise<void>;
    };
  };
}
function privacyApi(): PrivacyApi | undefined {
  return (browser as unknown as { privacy?: PrivacyApi }).privacy;
}

@customElement('network-panel')
export class NetworkPanel extends LitElement {
  protected createRenderRoot() {
    return this;
  }

  @state() private pref: Pref | null = null;
  // WebRTC IP-handling policy (Firefox; behind the optional `privacy` permission).
  @state() private webrtc = 'default';
  @state() private webrtcPermission = false;

  async connectedCallback() {
    super.connectedCallback();
    this.pref = await prefStore.getValue();
    void this.loadWebrtc(); // WebRTC limiting works on both Firefox and Chromium
  }

  private async setProvider(key: string) {
    if (!this.pref) return;
    this.pref = { ...this.pref, ipProvider: key };
    await prefStore.setValue(this.pref);
  }

  private async setAutoVerify(minutes: number) {
    if (!this.pref) return;
    this.pref = { ...this.pref, autoVerify: minutes };
    await prefStore.setValue(this.pref);
  }

  private async setDefaultProxyDNS(on: boolean) {
    if (!this.pref) return;
    this.pref = { ...this.pref, proxyDNS: on };
    await prefStore.setValue(this.pref);
  }

  // --- WebRTC (Firefox) ----------------------------------------------------

  private async loadWebrtc() {
    this.webrtcPermission = await browser.permissions
      .contains({ permissions: ['privacy'] })
      .catch(() => false);
    if (this.webrtcPermission) {
      const r = await privacyApi()?.network.webRTCIPHandlingPolicy.get({}).catch(() => null);
      if (r) this.webrtc = r.value;
    }
  }

  private async setWebrtc(value: string) {
    if (!this.webrtcPermission) {
      // Lazily request `privacy`. Firefox prompts; deny leaves the setting alone.
      this.webrtcPermission = await browser.permissions
        .request({ permissions: ['privacy'] })
        .catch(() => false);
      if (!this.webrtcPermission) return;
    }
    this.webrtc = value;
    // https://bugzilla.mozilla.org/show_bug.cgi?id=1790270 - WebRTC can bypass
    // proxy.onRequest, so limiting it is what actually plugs the IP leak.
    await privacyApi()?.network.webRTCIPHandlingPolicy.set({ value }).catch(() => {});
  }

  render() {
    if (!this.pref) return html`<div class="p-8 text-sm text-muted">Loading...</div>`;
    const current = this.pref.ipProvider || DEFAULT_GEO_PROVIDER;
    const note = GEO_PROVIDERS_META.find((p) => p.key === current)?.note ?? '';
    return html`
      <div class="space-y-4">
        <div class="flex items-center min-h-9">
          <h1 class="text-xl font-medium">Network</h1>
        </div>

        ${this.section(
          'Location lookup provider',
          html`Used by <span class="text-fg">Detect</span> to read a proxy's exit IP and country.
          Only this provider is contacted - if it fails, switch to another here.`,
          html`
            <label class="block w-full max-w-xs">
              <select
                class="w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
                .value=${current}
                @change=${(e: Event) => this.setProvider((e.target as HTMLSelectElement).value)}
              >
                ${GEO_PROVIDERS_META.map(
                  (p) => html`<option value=${p.key} ?selected=${p.key === current}>${p.label}</option>`,
                )}
              </select>
            </label>
            <p class="text-xs text-faint">Returns: ${note}.</p>
            <p class="text-xs text-faint">
              All providers are keyless and queried over HTTPS, routed through the proxy being tested.
            </p>
          `,
        )}

        ${isFirefox ? this.renderAutoVerify() : nothing}
        ${this.renderWebrtc()}
        ${isFirefox ? this.renderProxyDNS() : nothing}
      </div>
    `;
  }

  private section(title: string, desc: TemplateResult | string, body: TemplateResult) {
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

  // Firefox only: Chrome's Verify needs a global proxy.settings switch, which is
  // too disruptive to run on a timer (it would reroute all traffic each cycle).
  private renderAutoVerify() {
    const current = this.pref?.autoVerify || 0;
    return this.section(
      'Auto-verify proxies',
      'Periodically check each active proxy in the background and refresh its exit IP and country. Only the check request is routed through the proxy, so your browsing is unaffected.',
      html`
        <label class="block w-full max-w-xs">
          <select
            class="w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
            .value=${String(current)}
            @change=${(e: Event) => this.setAutoVerify(Number((e.target as HTMLSelectElement).value))}
          >
            ${AUTO_VERIFY_OPTIONS.map(
              (o) => html`<option value=${o.value} ?selected=${o.value === current}>${o.label}</option>`,
            )}
          </select>
        </label>
      `,
    );
  }

  // Limit the IPs WebRTC exposes. WebRTC (video/voice calls) can sidestep the
  // proxy and reveal your real address; this is the only knob that stops it.
  private renderWebrtc() {
    const selected = WEBRTC_OPTIONS.find((o) => o.value === this.webrtc) ?? WEBRTC_OPTIONS[0]!;
    return this.section(
      'Stop WebRTC leaking your IP',
      'Video and voice calls (WebRTC) can reveal your real IP even when you are on a proxy. Choose how much to limit it.',
      html`
        <label class="block w-full max-w-sm">
          <select
            class="w-full bg-page border border-border-strong rounded px-2 py-1.5 text-sm outline-none focus:border-accent"
            .value=${this.webrtc}
            @change=${(e: Event) => this.setWebrtc((e.target as HTMLSelectElement).value)}
          >
            ${WEBRTC_OPTIONS.map(
              (o) => html`<option value=${o.value} ?selected=${o.value === this.webrtc}>${o.label}</option>`,
            )}
          </select>
        </label>
        <p class="text-xs text-muted leading-relaxed">${selected.desc}</p>
        ${this.webrtcPermission
          ? nothing
          : html`<p class="text-xs text-faint">Changing this asks for one extra permission, the first time.</p>`}
      `,
    );
  }

  // Firefox only: SOCKS DNS resolution at the proxy (vs locally) is the leak-free
  // default; this seeds the toggle on newly added proxies.
  private renderProxyDNS() {
    const on = this.pref?.proxyDNS !== false; // default on
    return this.section(
      'SOCKS DNS default',
      'Resolve hostnames at the SOCKS proxy instead of locally, so DNS lookups do not leak. Applies to new proxies you add; existing proxies keep their own setting.',
      html`
        <label class="flex items-center gap-2 text-sm cursor-pointer w-fit">
          <input
            type="checkbox"
            class="accent-accent"
            .checked=${on}
            @change=${(e: Event) => this.setDefaultProxyDNS((e.target as HTMLInputElement).checked)}
          />
          <span class="text-fg">Resolve DNS through the proxy by default</span>
        </label>
      `,
    );
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'network-panel': NetworkPanel;
  }
}
