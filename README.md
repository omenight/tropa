<p align="center">
  <img src="src/assets/logo.svg" height="72" alt="">
</p>

# Tropa

A modern proxy switcher for Firefox and Chromium browsers.

Tropa (from Russian *tropa*, "path") is built on a modern stack (WXT + Lit +
Tailwind + TypeScript). It imports your existing FoxyProxy v9 settings, so
switching over is lossless.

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

<p align="center">
  <img src="screenshots/popup.png" width="49%" alt="Toolbar popup">
  <img src="screenshots/proxies.png" width="49%" alt="Proxies panel">
</p>

<details>
<summary>More - routing, wellbeing, network, appearance, data</summary>

<p align="center">
  <img src="screenshots/routing.png" width="720" alt="Routing"><br>
  <img src="screenshots/wellbeing.png" width="720" alt="Wellbeing blocklist"><br>
  <img src="screenshots/network.png" width="720" alt="Network"><br>
  <img src="screenshots/appearance.png" width="720" alt="Appearance"><br>
  <img src="screenshots/data.png" width="720" alt="Data">
</p>
</details>

## Browsers

| Browser | Minimum |
|---|---|
| Firefox | 140 |
| Firefox for Android | 142 |
| Chrome / Edge / Brave / Chromium | 108 |

Both ship as Manifest V3.

## Development

Requires [Bun](https://bun.sh).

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
