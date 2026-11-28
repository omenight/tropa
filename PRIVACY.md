# Privacy Policy

Tropa is free and open source software. It does not collect or share any user
data. There is no telemetry, no analytics, no cookies, no web beacons, no
accounts, and no advertising. All behavior is described below, and the
[source code](https://github.com/omenight/tropa) is available to verify.

### Your data

Tropa does not collect any personally identifiable information, visited sites, or
traffic. Everything you enter - proxy addresses, patterns, settings - is stored
locally in your browser. When you uninstall the extension, the browser deletes it.

### Authentication

Proxy usernames and passwords are sent only to the proxy servers you configure,
to authenticate your own connections. They are never sent anywhere else.

### Sync

Sync is optional and off by default. When enabled, your settings are synced by
your browser's own sync (Firefox Sync / Chrome profile sync) - Tropa has no
server and never sees the data.

### Verify / Detect location

When you use Verify (or auto-verify), Tropa sends one request through the proxy
to a location provider you choose (for example ipinfo.io) to read the proxy's
exit IP and country. This runs only when you trigger it, and no other data is
sent or stored.

### Log (Firefox)

The Log page shows live network details as they happen. Nothing on it is stored
or transmitted; it is gone when you close or refresh the page.

### WebRTC limiting

Limiting WebRTC uses the optional `privacy` permission to change a browser
setting. It is requested only when you turn it on, and sends no data anywhere.

### Questions

Open an issue at https://github.com/omenight/tropa/issues.
