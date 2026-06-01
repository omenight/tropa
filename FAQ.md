# FAQ

**Is Tropa related to FoxyProxy?**
Tropa is an independent redesign based on the FoxyProxy browser extension,
rebuilt on a modern stack (WXT + Lit + Tailwind + TypeScript). It is not
affiliated with or endorsed by FoxyProxy and does not track upstream - it is its
own project, under the same GPL v2 license.

**Can I import my FoxyProxy settings?**
Yes. Tropa's storage format is compatible with FoxyProxy v9 JSON exports. In
FoxyProxy, export your settings, then in Tropa open **Data -> Import** and pick
the file. Older FoxyProxy formats (v3-v8) are not supported - export from v9
first.

**Which browsers are supported?**
Firefox 128+ (including Firefox for Android) and Chromium 108+ (Chrome, Edge,
Brave, Chromium). Both use Manifest V3.

**Why are some features missing on Chrome?**
Per-tab proxies, per-container proxies, and the request log rely on Firefox-only
APIs (`proxy.onRequest`, `contextualIdentities`), so they are hidden on Chromium
rather than shown as broken.

**Do authenticated proxies work on Chrome?**
HTTP/HTTPS proxy authentication works on Chromium 108+ and Firefox. SOCKS5
authentication is the exception on Chromium (a browser limitation); Tropa warns
you in the proxy editor when that combination can't work.

**Does Tropa collect any data?**
No. There is no telemetry, no accounts, and no ads. Everything is stored locally
in your browser. See [PRIVACY.md](PRIVACY.md).
