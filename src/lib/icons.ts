// Inline SVG icon set. Path data is the official Lucide geometry, copied
// verbatim from the `lucide-static` package (ISC/MIT) - run-time-free, only the
// glyphs we use are embedded. To add or refresh one:
//   sed -E 's/.*<svg[^>]*>//; s#</svg>.*##' node_modules/lucide-static/icons/<name>.svg
//
// Rendered as Lit svg templates so they drop into html`` and inherit size/stroke
// from the surrounding text color. No emojis anywhere in the UI.

import { svg, type SVGTemplateResult } from 'lit';

function lucide(body: SVGTemplateResult, size = 16): SVGTemplateResult {
  // inline-block + align-middle so the glyph centers with adjacent text instead
  // of sitting on the baseline (fixes icon/label alignment everywhere).
  return svg`<svg xmlns="http://www.w3.org/2000/svg" width=${size} height=${size}
    viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"
    stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
    class="inline-block align-middle shrink-0">${body}</svg>`;
}

export const chevronDown = (s?: number) => lucide(svg`<path d="m6 9 6 6 6-6"/>`, s);
export const chevronRight = (s?: number) => lucide(svg`<path d="m9 18 6-6-6-6"/>`, s);
export const plus = (s?: number) =>
  lucide(svg`<path d="M5 12h14"/><path d="M12 5v14"/>`, s);
export const copy = (s?: number) =>
  lucide(svg`<rect width="14" height="14" x="8" y="8" rx="2" ry="2"/><path d="M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2"/>`, s);
export const trash = (s?: number) =>
  lucide(svg`<path d="M10 11v6"/><path d="M14 11v6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/><path d="M3 6h18"/><path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/>`, s);
export const eye = (s?: number) =>
  lucide(svg`<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>`, s);
export const eyeOff = (s?: number) =>
  lucide(svg`<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>`, s);
export const x = (s?: number) =>
  lucide(svg`<path d="M18 6 6 18"/><path d="m6 6 12 12"/>`, s);
export const arrowUp = (s?: number) =>
  lucide(svg`<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>`, s);
export const arrowDown = (s?: number) =>
  lucide(svg`<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>`, s);
export const globe = (s?: number) =>
  lucide(svg`<circle cx="12" cy="12" r="10"/><path d="M12 2a14.5 14.5 0 0 0 0 20 14.5 14.5 0 0 0 0-20"/><path d="M2 12h20"/>`, s);
export const alertTriangle = (s?: number) =>
  lucide(svg`<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>`, s);
export const search = (s?: number) =>
  lucide(svg`<path d="m21 21-4.34-4.34"/><circle cx="11" cy="11" r="8"/>`, s);
export const check = (s?: number) => lucide(svg`<path d="M20 6 9 17l-5-5"/>`, s);
export const info = (s?: number) =>
  lucide(svg`<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>`, s);
export const download = (s?: number) =>
  lucide(svg`<path d="M12 15V3"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><path d="m7 10 5 5 5-5"/>`, s);
export const upload = (s?: number) =>
  lucide(svg`<path d="M12 3v12"/><path d="m17 8-5-5-5 5"/><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>`, s);
export const zap = (s?: number) =>
  lucide(svg`<path d="M4 14a1 1 0 0 1-.78-1.63l9.9-10.2a.5.5 0 0 1 .86.46l-1.92 6.02A1 1 0 0 0 13 10h7a1 1 0 0 1 .78 1.63l-9.9 10.2a.5.5 0 0 1-.86-.46l1.92-6.02A1 1 0 0 0 11 14z"/>`, s);
export const lock = (s?: number) =>
  lucide(svg`<rect width="18" height="11" x="3" y="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/>`, s);
export const shieldAlert = (s?: number) =>
  lucide(svg`<path d="M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"/><path d="M12 8v4"/><path d="M12 16h.01"/>`, s);
export const layers = (s?: number) =>
  lucide(svg`<path d="M12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83z"/><path d="M2 12a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 12"/><path d="M2 17a1 1 0 0 0 .58.91l8.6 3.91a2 2 0 0 0 1.65 0l8.58-3.9A1 1 0 0 0 22 17"/>`, s);

// Sidebar nav glyphs.
export const server = (s?: number) =>
  lucide(svg`<rect width="20" height="8" x="2" y="2" rx="2" ry="2"/><rect width="20" height="8" x="2" y="14" rx="2" ry="2"/><line x1="6" x2="6.01" y1="6" y2="6"/><line x1="6" x2="6.01" y1="18" y2="18"/>`, s);
export const route = (s?: number) =>
  lucide(svg`<circle cx="6" cy="19" r="3"/><path d="M9 19h8.5a3.5 3.5 0 0 0 0-7h-11a3.5 3.5 0 0 1 0-7H15"/><circle cx="18" cy="5" r="3"/>`, s);
export const network = (s?: number) =>
  lucide(svg`<rect x="16" y="16" width="6" height="6" rx="1"/><rect x="2" y="16" width="6" height="6" rx="1"/><rect x="9" y="2" width="6" height="6" rx="1"/><path d="M5 16v-3a1 1 0 0 1 1-1h12a1 1 0 0 1 1 1v3"/><path d="M12 12V8"/>`, s);
export const keyboard = (s?: number) =>
  lucide(svg`<path d="M10 8h.01"/><path d="M12 12h.01"/><path d="M14 8h.01"/><path d="M16 12h.01"/><path d="M18 8h.01"/><path d="M6 8h.01"/><path d="M7 16h10"/><path d="M8 12h.01"/><rect width="20" height="16" x="2" y="4" rx="2"/>`, s);
export const flaskConical = (s?: number) =>
  lucide(svg`<path d="M14 2v6a2 2 0 0 0 .245.96l5.51 10.08A2 2 0 0 1 18 22H6a2 2 0 0 1-1.755-2.96l5.51-10.08A2 2 0 0 0 10 8V2"/><path d="M6.453 15h11.094"/><path d="M8.5 2h7"/>`, s);
export const scrollText = (s?: number) =>
  lucide(svg`<path d="M15 12h-5"/><path d="M15 8h-5"/><path d="M19 17V5a2 2 0 0 0-2-2H4"/><path d="M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3"/>`, s);
export const database = (s?: number) =>
  lucide(svg`<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5V19A9 3 0 0 0 21 19V5"/><path d="M3 12A9 3 0 0 0 21 12"/>`, s);
export const leaf = (s?: number) =>
  lucide(svg`<path d="M11 20A7 7 0 0 1 9.8 6.1C15.5 5 17 4.48 19 2c1 2 2 4.18 2 8 0 5.5-4.78 10-10 10Z"/><path d="M2 21c0-3 1.85-5.36 5.08-6C9.5 14.52 12 13 13 12"/>`, s);
export const palette = (s?: number) =>
  lucide(svg`<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><circle cx="13.5" cy="6.5" r=".5" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".5" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".5" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".5" fill="currentColor"/>`, s);

// Appearance controls.
export const monitor = (s?: number) =>
  lucide(svg`<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>`, s);
export const sun = (s?: number) =>
  lucide(svg`<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>`, s);
export const moon = (s?: number) =>
  lucide(svg`<path d="M20.985 12.486a9 9 0 1 1-9.473-9.472c.405-.022.617.46.402.803a6 6 0 0 0 8.268 8.268c.344-.215.825-.004.803.401"/>`, s);
export const type = (s?: number) =>
  lucide(svg`<path d="M12 4v16"/><path d="M4 7V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2"/><path d="M9 20h6"/>`, s);

// Tropa brand mark. Filled (not stroked, so it doesn't use lucide()); the same
// glyph as public/icon/*.png. Inherits color from currentColor - render it in
// text-accent for the brand azure. Source: src/assets/logo.svg.
export const logo = (size = 18): SVGTemplateResult =>
  svg`<svg xmlns="http://www.w3.org/2000/svg" width=${size} height=${size}
    viewBox="242 242 540 540" fill="currentColor" aria-hidden="true"
    class="inline-block align-middle shrink-0"><g transform="translate(0,964) scale(0.1,-0.1)"><path d="M3160 6160 l0 -490 872 -2 873 -3 -110 -85 c-270 -208 -553 -547 -711 -850 -208 -397 -296 -760 -297 -1220 -1 -377 43 -631 174 -1009 21 -63 39 -116 39 -118 0 -1 108 -3 240 -3 132 0 240 3 240 6 0 4 -20 49 -45 100 -276 576 -365 1200 -249 1760 13 67 74 274 93 319 98 230 150 332 244 472 230 341 542 610 934 807 159 80 159 78 8 -76 -499 -508 -698 -947 -697 -1533 2 -599 246 -1163 750 -1737 52 -60 99 -108 103 -108 5 0 9 727 9 1640 l0 1640 725 0 725 0 0 490 0 490 -1960 0 -1960 0 0 -490z"/></g></svg>`;
