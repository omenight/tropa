<p align="center">
  <img src="src/assets/logo.svg" height="72" alt="">
</p>

# Tropa

A minimal, modern proxy switcher for Firefox and Chromium browsers.

Most proxy extensions have grown heavy over the years, with crowded settings
pages, dated interfaces and features few people use. Tropa keeps what you
actually need, switching proxies and routing sites through them, in a small,
clean interface that stays out of your way. It's lightweight, and it imports
your existing FoxyProxy v9 settings, so switching over is lossless.

## Install

- **Firefox:** [addons.mozilla.org/firefox/addon/tropa](https://addons.mozilla.org/firefox/addon/tropa/)
- **Chrome / Edge / Brave:** [Chrome Web Store](https://chromewebstore.google.com/detail/tropa/eaeighpdajffppafigihagnooihedbmh)

## Features

- Switch proxies from the toolbar, or route per-site with include/exclude patterns
- HTTP, HTTPS, SOCKS4/5, and PAC proxies, with authentication
- Passthrough list and per-country "local sites" bypass
- Per-tab and per-container / private-window proxies (Firefox)
- Verify a proxy's real exit IP and country
- WebRTC IP-leak limiting, optional browser-native sync, light/dark themes
- Wellbeing blocklist - an always-on site blocker, independent of the proxy

No accounts, no telemetry, no ads. See [PRIVACY.md](PRIVACY.md).

## Screenshots

<table>
  <tr>
    <td align="center" width="50%"><img src="screenshots/popup.png" alt="Toolbar popup"><br>Toolbar popup</td>
    <td align="center" width="50%"><img src="screenshots/proxies.png" alt="Proxies"><br>Proxies</td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="screenshots/routing.png" alt="Routing"><br>Routing</td>
    <td align="center" width="50%"><img src="screenshots/wellbeing.png" alt="Wellbeing blocklist"><br>Wellbeing blocklist</td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="screenshots/network.png" alt="Network"><br>Network</td>
    <td align="center" width="50%"><img src="screenshots/appearance.png" alt="Appearance"><br>Appearance</td>
  </tr>
  <tr>
    <td align="center" width="50%"><img src="screenshots/data.png" alt="Data"><br>Data</td>
    <td></td>
  </tr>
</table>

## Browsers

| Browser | Minimum |
|---|---|
| Firefox | 140 |
| Firefox for Android | 142 |
| Chrome / Edge / Brave / Chromium | 108 |

Both ship as Manifest V3.

## Development

Built with WXT, Lit, Tailwind and TypeScript. Requires [Bun](https://bun.sh).

```bash
bun install            # install deps (also runs `wxt prepare`)

bun run dev            # Chrome, hot-reload, clean profile
bun run dev:firefox    # Firefox

bun run build          # production build -> .output/chrome-mv3/
bun run build:firefox  # -> .output/firefox-mv3/

bun run compile        # type-check only
```

### Load a build manually

- **Chrome:** `chrome://extensions` -> Developer Mode -> Load unpacked -> `.output/chrome-mv3/`
- **Firefox:** `about:debugging#/runtime/this-firefox` -> Load Temporary Add-on -> `.output/firefox-mv3/manifest.json`

## License

[GPL v2](LICENSE). Tropa includes code originally derived from
[FoxyProxy](https://github.com/foxyproxy/browser-extension) (GPL v2).
