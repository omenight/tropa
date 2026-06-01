// Supplies credentials for HTTP/HTTPS proxies via webRequest.onAuthRequired.
// Works on Chrome 108+ and Firefox 126+ (needs the webRequestAuthProvider
// permission, declared in the manifest).
//
// pending[requestId] is load-bearing: without it Chrome calls onAuthRequired in
// an endless loop whenever a proxy rejects the supplied credentials. We answer
// a given request once, then cancel on the retry.

import type { ProxyEntry } from '../lib/pref';

interface AuthDetails {
  requestId: string;
  isProxy: boolean;
  challenger: { host: string; port: number };
}

interface Credentials {
  username: string;
  password: string;
}

export class Authentication {
  private static data: Record<string, Credentials> = {};
  private static pending: Record<string, true> = {};

  static {
    const urls = ['<all_urls>'];
    browser.webRequest.onAuthRequired.addListener(
      (e) => this.process(e as unknown as AuthDetails),
      { urls },
      ['blocking'],
    );
    browser.webRequest.onCompleted.addListener((e) => this.clearPending(e.requestId), { urls });
    browser.webRequest.onErrorOccurred.addListener((e) => this.clearPending(e.requestId), { urls });
  }

  /** Rebuild the host:port -> credentials lookup from the current proxy list. */
  static init(data: ProxyEntry[]): void {
    this.data = {};
    for (const { hostname, port, username, password } of data) {
      if (hostname && port && username && password) {
        this.data[`${hostname}:${port}`] = { username, password };
      }
    }
  }

  static process(e: AuthDetails) {
    // true for Proxy-Authenticate (proxy), false for WWW-Authenticate (site).
    if (!e.isProxy) return;

    // Forward to the request log panel (Firefox) if anything is listening.
    browser.runtime.sendMessage({ id: 'onAuthRequired', e }).catch(() => {});

    // Already answered this request once and it came back -> stop the loop.
    if (this.pending[e.requestId]) return { cancel: true };

    const creds = this.data[`${e.challenger.host}:${e.challenger.port}`];
    if (creds) {
      this.pending[e.requestId] = true;
      return { authCredentials: creds };
    }
    return;
  }

  static clearPending(requestId: string): void {
    delete this.pending[requestId];
  }
}
