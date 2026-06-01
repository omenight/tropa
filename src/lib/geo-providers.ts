// UI-safe metadata for the geo providers used by Detect (proxy.ts holds the
// actual fetch URLs + parsers, keyed by the same `key`). Kept separate so the
// options UI can list providers without importing the background engine.

export interface GeoProviderMeta {
  key: string;
  label: string;
  note: string;
}

export const DEFAULT_GEO_PROVIDER = 'ipinfo.io';

export const GEO_PROVIDERS_META: GeoProviderMeta[] = [
  { key: 'ipinfo.io', label: 'ipinfo.io', note: 'IP, country, and city' },
  { key: 'ipwho.is', label: 'ipwho.is', note: 'IP, country, and city' },
  { key: 'ifconfig.me', label: 'ifconfig.me', note: 'IP only (no country or city)' },
];
