import { chromium, type BrowserContext, type Page } from 'playwright';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Pattern, Pref, ProxyEntry } from '../src/lib/pref';

const ROOT = resolve(import.meta.dirname, '..');
const EXT_DIR = join(ROOT, '.output/chrome-mv3');
const OUT_DIR = join(ROOT, 'screenshots');
const STORE_DIR = join(ROOT, '.output/store-screenshots');

const VIEWPORT = { width: 1280, height: 800 };
const DPR = 2;
const POPUP_HEIGHT_SHARE = 0.78;
const POPUP_MAX_WIDTH_SHARE = 0.8;
const POPUP_RADIUS = 10;
const MARQUEE = { width: 1400, height: 560 };
const MARQUEE_POPUP_HEIGHT = 420;
const PANELS = ['proxies', 'routing', 'wellbeing', 'network', 'appearance', 'data'];

const wildcard = (pattern: string, title = ''): Pattern => ({ type: 'wildcard', title, pattern, active: true });

function proxy(fields: Partial<ProxyEntry>): ProxyEntry {
  return {
    active: true,
    title: '',
    type: 'http',
    hostname: '',
    port: '',
    username: '',
    password: '',
    cc: '',
    city: '',
    ip: '',
    color: '',
    pac: '',
    pacString: '',
    proxyDNS: true,
    include: [],
    exclude: [],
    tabProxy: [],
    ...fields,
  };
}

const DEMO_PREF: Pref = {
  mode: 'us-ny.proxy.example:8080',
  sync: false,
  autoBackup: false,
  passthrough: ['<local>', 'localhost', '127.0.0.1', '*.lan', '192.168.0.0/16', '# staging.example.net'].join('\n'),
  theme: '',
  container: {},
  commands: {},
  localSites: 'de',
  showExitIp: true,
  popupSiteCard: true,
  appearance: { theme: 'dark', font: 'system' },
  wellbeing: {
    enabled: true,
    action: 'block',
    redirectUrl: '',
    patterns: ['reddit.com', '*.youtube.com', 'news.ycombinator.com', 'x.com'],
  },
  data: [
    proxy({
      title: 'US - New York',
      type: 'https',
      hostname: 'us-ny.proxy.example',
      port: '8080',
      username: 'demo',
      password: 'demo',
      cc: 'US',
      city: 'New York',
      ip: '203.0.113.24',
      include: [wildcard('*.streaming.example', 'Streaming'), wildcard('*.news.example', 'News')],
    }),
    proxy({
      title: 'Germany - Frankfurt',
      type: 'socks5',
      hostname: 'de-fra.proxy.example',
      port: '1080',
      cc: 'DE',
      city: 'Frankfurt',
      ip: '198.51.100.7',
    }),
    proxy({
      title: 'Japan - Tokyo',
      type: 'http',
      hostname: 'jp-tok.proxy.example',
      port: '3128',
      cc: 'JP',
      city: 'Tokyo',
      ip: '203.0.113.99',
    }),
    proxy({ title: 'Work PAC', type: 'pac', pac: 'https://corp.example/proxy.pac' }),
  ],
};

interface Session {
  context: BrowserContext;
  extensionId: string;
  close: () => Promise<void>;
}

async function launch(viewport: { width: number; height: number }, deviceScaleFactor: number): Promise<Session> {
  const profile = mkdtempSync(join(tmpdir(), 'tropa-shots-'));
  const context = await chromium.launchPersistentContext(profile, {
    channel: 'chromium',
    headless: true,
    viewport,
    deviceScaleFactor,
    colorScheme: 'dark',
    args: [`--disable-extensions-except=${EXT_DIR}`, `--load-extension=${EXT_DIR}`],
  });
  // Keep the shots offline: nothing but the extension's own pages may load.
  await context.route('**/*', (route) =>
    route.request().url().startsWith('chrome-extension://') ? route.continue() : route.abort(),
  );

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent('serviceworker'));
  const extensionId = new URL(worker.url()).host;
  await worker.evaluate((pref) => chrome.storage.local.set({ pref }), DEMO_PREF);

  return {
    context,
    extensionId,
    close: async () => {
      await context.close();
      rmSync(profile, { recursive: true, force: true });
    },
  };
}

async function settle(page: Page) {
  await page.waitForFunction(() => !document.body.innerText.includes('Loading...'));
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

async function openPage(session: Session, path: string): Promise<Page> {
  const page = await session.context.newPage();
  await page.goto(`chrome-extension://${session.extensionId}/${path}`);
  await settle(page);
  return page;
}

function darkTokens(): Record<string, string> {
  const css = readFileSync(join(ROOT, 'src/styles/tailwind.css'), 'utf8');
  const root = css.match(/:root\s*\{([^}]*)\}/)?.[1] ?? '';
  const tokens: Record<string, string> = {};
  for (const [, name, value] of root.matchAll(/--([\w-]+):\s*([^;]+);/g)) tokens[name!] = value!.trim();
  for (const key of ['page', 'surface', 'border-strong', 'accent']) {
    if (!tokens[key]) throw new Error(`Dark token --${key} not found in tailwind.css`);
  }
  return tokens;
}

interface PopupShot {
  shot: Buffer;
  size: { width: number; height: number };
  scale: number;
}

async function capturePopup(main: Session): Promise<PopupShot> {
  const measure = await openPage(main, 'popup.html');
  const size = await measure.evaluate(() => {
    const r = document.body.getBoundingClientRect();
    return { width: Math.ceil(r.width), height: Math.ceil(r.height) };
  });
  await measure.close();

  // Render the popup at the scale it will be shown at so text stays sharp.
  const scale = Math.min(
    (VIEWPORT.height * POPUP_HEIGHT_SHARE) / size.height,
    (VIEWPORT.width * POPUP_MAX_WIDTH_SHARE) / size.width,
  );
  const session = await launch(size, scale * DPR);
  try {
    const page = await openPage(session, 'popup.html');
    return { shot: await page.locator('body').screenshot(), size, scale };
  } finally {
    await session.close();
  }
}

async function composePopup(main: Session, { shot, size, scale }: PopupShot): Promise<Buffer> {
  const t = darkTokens();
  const w = size.width * scale;
  const h = size.height * scale;
  const page = await main.context.newPage();
  await page.setContent(`<!doctype html>
<html><body style="margin:0">
<div style="
  width:${VIEWPORT.width}px; height:${VIEWPORT.height}px; display:grid; place-items:center;
  background:
    radial-gradient(ellipse 55% 60% at 50% 50%, color-mix(in oklch, ${t.accent} 30%, transparent), transparent 72%),
    linear-gradient(160deg, ${t.surface}, ${t.page} 60%);">
  <img src="data:image/png;base64,${shot.toString('base64')}" style="
    display:block; width:${w}px; height:${h}px;
    border-radius:${POPUP_RADIUS * scale}px;
    outline:${scale}px solid ${t['border-strong']}; outline-offset:-${scale}px;
    box-shadow: 0 ${12 * scale}px ${40 * scale}px rgb(0 0 0 / 0.55), 0 ${2 * scale}px ${6 * scale}px rgb(0 0 0 / 0.4);">
</div>
</body></html>`);
  await page.evaluate(() => Promise.all([...document.images].map((img) => img.decode())));
  const out = await page.screenshot();
  await page.close();
  return out;
}

async function composeMarquee(main: Session, { shot, size }: PopupShot): Promise<Buffer> {
  const t = darkTokens();
  const scale = MARQUEE_POPUP_HEIGHT / size.height;
  const logo = readFileSync(join(ROOT, 'src/assets/logo.svg')).toString('base64');
  const page = await main.context.newPage();
  await page.setViewportSize(MARQUEE);
  await page.setContent(`<!doctype html>
<html><body style="margin:0; font-family:'Noto Sans', system-ui, sans-serif">
<div style="
  width:${MARQUEE.width}px; height:${MARQUEE.height}px; box-sizing:border-box; padding:0 96px;
  display:flex; align-items:center; justify-content:space-between; gap:64px;
  background:
    radial-gradient(ellipse 40% 75% at 74% 50%, color-mix(in oklch, ${t.accent} 30%, transparent), transparent 72%),
    linear-gradient(160deg, ${t.surface}, ${t.page} 60%);">
  <div>
    <div style="display:flex; align-items:center; gap:20px">
      <img src="data:image/svg+xml;base64,${logo}" style="width:76px; height:76px">
      <span style="color:${t.fg}; font-size:72px; font-weight:600; letter-spacing:-0.01em">Tropa</span>
    </div>
    <p style="margin:28px 0 0; color:${t.fg}; font-size:30px; line-height:1.35">A modern proxy switcher<br>for Firefox and Chromium</p>
    <p style="margin:20px 0 0; color:${t.muted}; font-size:21px">Per-site routing - exit IP check - site blocker</p>
  </div>
  <img src="data:image/png;base64,${shot.toString('base64')}" style="
    display:block; flex:none; width:${size.width * scale}px; height:${size.height * scale}px;
    border-radius:${POPUP_RADIUS * scale}px;
    outline:${scale}px solid ${t['border-strong']}; outline-offset:-${scale}px;
    box-shadow: 0 ${12 * scale}px ${40 * scale}px rgb(0 0 0 / 0.55), 0 ${2 * scale}px ${6 * scale}px rgb(0 0 0 / 0.4);">
</div>
</body></html>`);
  await page.evaluate(async () => {
    await Promise.all([...document.images].map((img) => img.decode()));
    await document.fonts.ready;
  });
  const out = await page.screenshot({ scale: 'css' });
  await page.close();
  return out;
}

function hasMagick(): boolean {
  try {
    execFileSync('magick', ['-version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function main() {
  if (!existsSync(join(EXT_DIR, 'manifest.json'))) {
    throw new Error(`No Chrome build at ${EXT_DIR}. Run \`bun run build\` first.`);
  }
  mkdirSync(OUT_DIR, { recursive: true });
  mkdirSync(STORE_DIR, { recursive: true });

  const shots = new Map<string, Buffer>();
  const session = await launch(VIEWPORT, DPR);
  try {
    for (const panel of PANELS) {
      const page = await openPage(session, `options.html#${panel}`);
      const overflow = await page.evaluate(() => document.documentElement.scrollHeight - innerHeight);
      if (overflow > 0) console.warn(`${panel}: content overflows the viewport by ${overflow}px`);
      shots.set(panel, await page.screenshot());
      await page.close();
    }
    const popup = await capturePopup(session);
    shots.set('popup', await composePopup(session, popup));
    const marquee = await composeMarquee(session, popup);

    const magick = hasMagick();
    if (!magick) console.warn('ImageMagick not found: PNGs are written unoptimized.');
    for (const [name, png] of shots) {
      const full = join(OUT_DIR, `${name}.png`);
      const store = join(STORE_DIR, `${name}.png`);
      writeFileSync(full, png);
      if (magick) {
        execFileSync('magick', [full, '-strip', '-define', 'png:compression-level=9', full]);
        execFileSync('magick', [full, '-filter', 'Lanczos', '-resize', '1280x800!', '-strip', '-alpha', 'off', store]);
      } else {
        const page = await session.context.newPage();
        await page.setViewportSize(VIEWPORT);
        await page.setContent(
          `<body style="margin:0"><img style="display:block;width:100%" src="data:image/png;base64,${png.toString('base64')}"></body>`,
        );
        await page.evaluate(() => document.images[0]!.decode());
        writeFileSync(store, await page.screenshot({ scale: 'css' }));
        await page.close();
      }
      console.log(`${name}: ${full}`);
    }

    const marqueePath = join(STORE_DIR, 'marquee.png');
    writeFileSync(marqueePath, marquee);
    if (magick) execFileSync('magick', [marqueePath, '-strip', '-alpha', 'off', marqueePath]);
    console.log(`marquee: ${marqueePath}`);
  } finally {
    await session.close();
  }
}

await main();
