// Appearance: applies the theme / font choice to the document.
//
// The CSS in styles/tailwind.css holds the per-theme token values and the fixed
// azure accent. This module only flips the knobs at runtime:
//   - theme -> the [data-theme] attribute (absent = follow the OS)
//   - font  -> the --app-font custom property
//
// The current choice is mirrored to localStorage so a page can paint in the
// right theme synchronously on its next load, before the async pref read lands
// (no flash). Options and the popup share the extension origin, so the mirror is
// shared between them.

import { defaultAppearance, type AppearanceConfig, type FontChoice } from './pref';

const FONT_STACKS: Record<FontChoice, string> = {
  mono: "'JetBrains Mono Variable', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace",
  system:
    "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, 'Apple Color Emoji', sans-serif",
  'system-mono':
    "ui-monospace, SFMono-Regular, 'SF Mono', Menlo, Consolas, 'Liberation Mono', monospace",
};

const MIRROR_KEY = 'tropa.appearance';

export function applyAppearance(cfg: AppearanceConfig): void {
  const el = document.documentElement;
  const style = el.style;

  // Theme: absent attribute follows the OS; light/dark force it.
  if (cfg.theme === 'system') el.removeAttribute('data-theme');
  else el.setAttribute('data-theme', cfg.theme);

  // Font.
  style.setProperty('--app-font', FONT_STACKS[cfg.font] ?? FONT_STACKS.mono);

  // Mirror for the next synchronous boot.
  try {
    localStorage.setItem(MIRROR_KEY, JSON.stringify(cfg));
  } catch {
    /* private mode / disabled storage - non-fatal */
  }
}

/** Apply the last-known appearance synchronously from the localStorage mirror,
 * before the async pref read, so the first paint is in the right theme. */
export function applyMirroredAppearance(): void {
  let cfg = defaultAppearance();
  try {
    const raw = localStorage.getItem(MIRROR_KEY);
    if (raw) cfg = { ...cfg, ...JSON.parse(raw) };
  } catch {
    /* fall back to defaults */
  }
  applyAppearance(cfg);
}
