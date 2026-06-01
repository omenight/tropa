export class Pattern {

  // showError from options.js, not from migrate.js
  static validate(str, type, showError) {
    // --- match pattern
    if (type === 'match') {
      if (this.validMatchPattern(str)) { return true; }

      // not valid
      if (showError) {
        const error = this.checkMatchPattern(str);
        error && alert(['Error creating RegExp for pattern', str, error].join('\n'));
      }
      return;
    }

    // --- wildcard & regex
    const pat = this.get(str, type);
    try {
      new RegExp(pat);
      return true;
    }
    catch (error) {
      showError && alert(['Error creating RegExp for pattern', str, error].join('\n'));
    }
  }

  static get(str, type) {
    return type === 'wildcard' ? this.convertWildcard(str) :
      type === 'match' ? this.convertMatchPattern(str) : str;
  }

  // convert wildcard to regex string (used by both the Firefox on-request engine
  // and the Chrome PAC matcher, so they always agree).
  // A leading "*." on a host means the domain AND its subdomains, e.g.
  // *.example.com/* matches example.com and www.example.com but not
  // notexample.com or example.com.evil.com. This folds in what used to be the
  // separate "match pattern" type. A leading "*." that isn't a host (e.g. *.png)
  // keeps the plain wildcard meaning.
  static convertWildcard(str) {
    // catch all
    if (str === '*') { return '\\w+'; }

    // pull off an optional scheme wildcard so the host can be anchored
    let schemeRe = '';
    let hasScheme = false;
    const m = str.match(/^(\*|[a-z][a-z0-9+.-]*):\/\//i);
    if (m) {
      hasScheme = true;
      schemeRe = (m[1] === '*' ? '[a-z][a-z0-9+.-]*' : m[1].replace(/[.+]/g, '\\$&')) + ':\\/\\/';
      str = str.slice(m[0].length);
    }

    // leading "*." => apex + any subdomain, but only when it's clearly a host: a
    // scheme was given, OR there's a path "/", OR it looks like a multi-label domain
    const host = str.split('/')[0];
    const looksDomain = /^\*\.[^/.]+\.[^/.]/.test(host);
    let subRe = '';
    if (str.startsWith('*.') && (hasScheme || str.includes('/') || looksDomain)) {
      subRe = '(?:[^/.]+\\.)*';
      str = str.slice(2);
    }

    // escape regular expression special characters (minus * ?), expand wildcards
    const body = str.replace(/[.+^${}()|[\]\\]/g, '\\$&')
                    .replace(/^\*|\*$/g, '')                  // trim start/end *
                    .replaceAll('*', '.*')
                    .replaceAll('?', '.');

    if (hasScheme) { return schemeRe + subRe + body; }        // anchored at scheme://
    if (subRe) { return '(?:\\/\\/|\\.)' + subRe + body; }     // bound host start with // or .
    return body;                                              // legacy behavior
  }

  // convert match pattern to regex string
  static convertMatchPattern(str) {
    // catch all
    if (str === '<all_urls>') { return '\\w+'; }

    // escape regular expression special characters, minus *
    str = str.replace(/[.+?^${}()|[\]\\]/g, '\\$&')
              .replace('*://', '.+://')                     // convert * scheme
              .replace('://*\\.', '://(.+\\.)?')            // match domains & subdomains
              .replaceAll('*', '.*');

    // match pattern matches the whole URL
    return '^' + str + '$';
  }

  static checkMatchPattern(str) {
    // catch all
    if (str === '<all_urls>') { return; }

    const [, scheme, host] = str.match(/^(.+):\/\/([^/]+)\/(.*)$/) || [];

    switch (true) {
      case !scheme || !host:
        return 'Invalid Pattern';

      case !['*', 'http', 'https', 'ws', 'wss'].includes(scheme):
        return scheme.includes('*')
          ? "'*' in scheme must be the only character"
          : 'Unsupported scheme';

      case host.substring(1).includes('*'):
        return "'*' in host must be at the start";

      case host.startsWith('*') && !host.startsWith('*.'):
        return "'*' in host must be the only character or be followed by '.'";

      case host.includes(':'):
        return 'Host must not include a port number';
    }
  }

  // --- test match pattern validity
  static validMatchPattern(p) {
    // file: is not valid for proxying purpose
    return p === '<all_urls>' ||
      /^(https?|\*):\/\/(\*|\*\.[^*:/]+|[^*:/]+)\/.*$/i.test(p);
  }

  static getPassthrough(str) {
    if (!str) { return [[], [], []]; }

    // RegExp string
    const regex = [];
    // 10.0.0.0/24 -> [ip, mask] e.g ['10.0.0.0', '255.255.255.0']
    const ipMask = [];
    // 10.0.0.0/24 -> [start, end] e.g. ['010000000000', '010000000255']
    const stEnd = [];

    str.split(/[\s,;]+/).forEach(i => {
      // The literal string <local> matches simple hostnames (no dots)
      if (i === '<local>') {
        regex.push('.+://[^.]+/');
        return;
      }

      // --- CIDR
      const [, ip, , mask] = i.match(/^(\d+(\.\d+){3})\/(\d+)$/) || [];
      if (ip && mask) {
        const netmask = this.getNetmask(mask);
        ipMask.push(ip, netmask);
        stEnd.push(this.getRange(ip, netmask));
        return;
      }

      // --- pattern
      i = i.replaceAll('.', '\\.')                          // literal '.'
            .replaceAll('*', '.*');                         // wildcard

      // starting with '.'
      i.startsWith('\\.') && (i = '.+://.+' + i);
      // add scheme
      !i.includes('://') && (i = '.+://' + i);
      // add start assertion
      // !i.startsWith('^') && (i = '^' + i);
      // add pathname
      i += '/';
      regex.push(i);
    });

    return [regex, ipMask, stEnd];
  }

  // ---------- CIDR ---------------------------------------
  // convert mask to netmask
  static getNetmask(mask) {
    return [...Array(4)].map(() => {
      const n = Math.min(mask, 8);
      mask -= n;
      return 256 - Math.pow(2, 8 - n);
    }).join('.');
  }

  // convert to padded start & end
  static getRange(ip, mask) {
    // ip array
    let st = ip.split('.');
    // mask array
    const ma = mask.split('.');
    // netmask wildcard array
    let end = st.map((v, i) => Math.min(v - ma[i] + 255, 255) + '');
    st = st.map(i => i.padStart(3, '0')).join('');
    end = end.map(i => i.padStart(3, '0')).join('');

    return [st, end];
  }
}