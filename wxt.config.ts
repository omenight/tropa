import { defineConfig } from 'wxt';
import tailwindcss from '@tailwindcss/vite';

// https://wxt.dev/api/config.html
export default defineConfig({
  srcDir: 'src',
  manifestVersion: 3,
  manifest: {
    name: 'Tropa',
    description: 'A modern proxy switcher - and more for browsing on your own terms',
    permissions: [
      'alarms',
      'contextMenus',
      'declarativeNetRequest',
      'downloads',
      'notifications',
      'proxy',
      'storage',
      'tabs',
      'webRequest',
      'webRequestAuthProvider',
    ],
    host_permissions: ['<all_urls>'],
    optional_permissions: ['privacy'],
    // Keyboard shortcuts (handled by src/engine/commands.ts). Declared without
    // suggested keys; users assign them in the browser's shortcut settings.
    commands: {
      proxyByPatterns: { description: 'Use proxy by patterns' },
      disable: { description: 'Turn the proxy off' },
      setProxy: { description: 'Use the assigned proxy' },
      includeHost: { description: 'Route the current site through the assigned proxy' },
      excludeHost: { description: 'Exclude the current site from the assigned proxy' },
      setTabProxy: { description: 'Set this tab to the assigned proxy' },
      unsetTabProxy: { description: 'Clear this tab proxy' },
    },
    minimum_chrome_version: '108',
    browser_specific_settings: {
      gecko: {
        id: 'tropa@0443n',
        strict_min_version: '128.0',
        // Firefox requires new extensions to declare data collection (since
        // 2025-11-03). Tropa collects/transmits no personal data - no telemetry,
        // no accounts; the Detect geo lookup goes to a user-chosen provider, not
        // us - so we declare the explicit "none". Firefox < 140 ignores the key.
        data_collection_permissions: { required: ['none'] },
      },
      gecko_android: {
        strict_min_version: '128.0',
      },
    },
  },
  // Open the options page as a full tab instead of embedded inside Firefox's
  // about:addons. WXT auto-generates options_ui with open_in_tab: false and the
  // generated value wins over the manifest config, so override it post-build.
  hooks: {
    'build:manifestGenerated': (wxt, manifest) => {
      if (manifest.options_ui) manifest.options_ui.open_in_tab = true;
      // Toolbar button rests at the muted (off) glyph - the default mode is Off,
      // and the engine swaps in the azure icon per-tab only when a site is
      // actually proxied. `manifest.icons` stays azure: that's the add-on's
      // identity icon (about:addons / chrome://extensions), not the toolbar.
      if (manifest.action) {
        manifest.action.default_icon = {
          16: 'icon/16-off.png',
          32: 'icon/32-off.png',
          48: 'icon/48-off.png',
          128: 'icon/128-off.png',
        };
      }
      // Tab Proxy is Firefox-only; drop its commands so they don't appear in
      // Chromium's keyboard-shortcut settings.
      if (wxt.config.browser !== 'firefox' && manifest.commands) {
        delete manifest.commands.setTabProxy;
        delete manifest.commands.unsetTabProxy;
      }
      // Containers are Firefox-only. contextualIdentities is requested on demand
      // from the Routing panel, so it's an optional permission - and only valid
      // on Firefox (Chromium rejects unknown permission strings).
      if (wxt.config.browser === 'firefox') {
        manifest.optional_permissions ??= [];
        // 'contextualIdentities' is Firefox-only and not in WXT's permission union.
        const opt = manifest.optional_permissions as string[];
        if (!opt.includes('contextualIdentities')) opt.push('contextualIdentities');
      }
    },
  },
  vite: () => ({
    plugins: [tailwindcss()],
  }),
});
