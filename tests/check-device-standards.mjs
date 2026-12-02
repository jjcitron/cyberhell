// Device standards suite for Cyberhell (phone-portrait, tcl-portrait, phone-landscape, desktop).
// Usage:
//   node tests/check-device-standards.mjs [base-url] [evidence-directory]
//   DEVICE_PROFILES=phone-portrait,tcl-portrait node tests/check-device-standards.mjs http://127.0.0.1:4191/ /tmp/legacy-standards
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
function loadChromium() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright',
    'playwright-core',
  ].filter(Boolean);
  for (const mod of candidates) {
    try {
      const loaded = require(mod);
      if (loaded?.chromium) return loaded.chromium;
    } catch { /* try next */ }
  }
  throw new Error('Playwright not found; install playwright or set PLAYWRIGHT_PATH');
}

const chromium = loadChromium();
const [base = 'http://127.0.0.1:4191/', output = '/tmp/cyberhell-device-standards'] = process.argv.slice(2);
await mkdir(output, { recursive: true });

const browserEnv = { ...process.env };
delete browserEnv.DISPLAY;
delete browserEnv.WAYLAND_DISPLAY;
const chromePath = process.env.CHROME_PATH || (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
const browser = await chromium.launch({
  headless: true,
  ...(chromePath && { executablePath: chromePath }),
  env: browserEnv,
  args: ['--ozone-platform=headless', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});

const profiles = {
  'phone-portrait': { width: 390, height: 844, touch: true, dpr: 3 },
  'tcl-portrait': { width: 800, height: 1280, touch: true, dpr: 1 },
  'phone-landscape': { width: 844, height: 390, touch: true, dpr: 3 },
  desktop: { width: 1280, height: 800, touch: false, dpr: 1 },
};
const results = {};

function gameURL(params) {
  const url = new URL('index.html', base.endsWith('/') ? base : base + '/');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  return url.href;
}

function watchErrors(page, errors) {
  const ignored404 = (url) => /\/api\/(event|packs)(?:\?|$)/.test(url || '');
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (/Failed to load resource: the server responded with a status of 404/.test(text)) return;
    errors.push(['console', text]);
  });
  page.on('pageerror', (err) => errors.push(['page', err.message]));
  page.on('response', (res) => {
    if (res.status() >= 400 && !(res.status() === 404 && ignored404(res.url()))) {
      errors.push(['http', res.status(), res.url()]);
    }
  });
}

async function verifyLayout(page, { portraitSplit = false } = {}) {
  const geometry = await page.evaluate(() => {
    const rect = (el) => {
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height };
    };
    const visible = (el) => {
      if (!el || el.getClientRects().length === 0) return false;
      const cs = getComputedStyle(el);
      return cs.display !== 'none' && cs.visibility !== 'hidden' && parseFloat(cs.opacity) > 0;
    };
    const canvasEl = document.getElementById('render-canvas');
    const hudSel = ['#hud-bar', '#crosshair-container'];
    const hud = {};
    for (const sel of hudSel) {
      const el = document.querySelector(sel);
      if (visible(el)) hud[el.id] = rect(el);
    }
    const hudBlocks = [...document.querySelectorAll('#hud-bar .hud-block')].filter(visible)
      .map((el, i) => ['hud-block-' + i, rect(el)]);
    const controls = {};
    const ctrlNodes = [
      ...document.querySelectorAll('#mobile-controls .tc-pad, #mobile-controls .tc-arrow, #mobile-controls .tc-icon, #tc-stick'),
      document.getElementById('fs-hud-btn'),
    ];
    for (const el of ctrlNodes) {
      if (!el || !visible(el)) continue;
      const key = el.id || ('tc-' + (el.dataset.act || 'icon'));
      controls[key] = rect(el);
    }
    return {
      canvas: canvasEl ? { ...rect(canvasEl), backingW: canvasEl.width, backingH: canvasEl.height } : null,
      hud,
      hudBlocks: Object.fromEntries(hudBlocks),
      controls,
      width: innerWidth,
      height: innerHeight,
    };
  });

  const intersects = (a, b) => a.left < b.right - 0.5 && a.right > b.left + 0.5 && a.top < b.bottom - 0.5 && a.bottom > b.top + 0.5;
  const rectGap = (a, b) => {
    const dx = Math.max(0, a.left - b.right, b.left - a.right);
    const dy = Math.max(0, a.top - b.bottom, b.top - a.bottom);
    return Math.hypot(dx, dy);
  };

  if (portraitSplit) {
    assert.ok(geometry.canvas, 'render-canvas must exist');
    assert.ok(Math.abs(geometry.canvas.width - geometry.canvas.height) <= 2,
      'portrait canvas must be square: ' + JSON.stringify(geometry.canvas));
    assert.ok(Math.abs(geometry.canvas.backingW - geometry.canvas.backingH) <= 2,
      'portrait canvas backing store must be square: ' + JSON.stringify(geometry.canvas));
    assert.ok(geometry.canvas.left >= -0.5 && geometry.canvas.top >= -0.5 &&
      geometry.canvas.right <= geometry.width + 0.5 && geometry.canvas.bottom <= geometry.height + 0.5,
      'portrait canvas exceeds viewport: ' + JSON.stringify(geometry.canvas));
    assert.ok(Math.abs(geometry.canvas.left - (geometry.width - geometry.canvas.right)) <= 2,
      'portrait canvas must be centered horizontally: ' + JSON.stringify(geometry.canvas));

    for (const [id, box] of Object.entries(geometry.hud)) {
      assert.ok(box.left >= geometry.canvas.left - 0.5 && box.top >= geometry.canvas.top - 0.5 &&
        box.right <= geometry.canvas.right + 0.5 && box.bottom <= geometry.canvas.bottom + 0.5,
        id + ' exceeds portrait square viewport: ' + JSON.stringify([box, geometry.canvas]));
    }
    const ctrlEntries = Object.entries(geometry.controls);
    assert.ok(ctrlEntries.length >= 10, 'expected portrait touch controls visible, got ' + ctrlEntries.length);
    for (const [i, [id, box]] of ctrlEntries.entries()) {
      assert.ok(box.top >= geometry.canvas.bottom - 0.5,
        id + ' overlaps portrait square canvas: ' + JSON.stringify([box, geometry.canvas]));
      assert.ok(box.left >= -0.5 && box.right <= geometry.width + 0.5 && box.bottom <= geometry.height + 0.5,
        id + ' exceeds viewport: ' + JSON.stringify(box));
      assert.ok(box.width >= 44 && box.height >= 44,
        id + ' target under 44px: ' + JSON.stringify(box));
      for (const [hId, hBox] of Object.entries(geometry.hudBlocks)) {
        assert.ok(!intersects(box, hBox), id + ' overlaps ' + hId);
      }
      for (const [otherId, otherBox] of ctrlEntries.slice(i + 1)) {
        assert.ok(!intersects(box, otherBox), id + ' overlaps ' + otherId + ' ' + JSON.stringify([box, otherBox]));
        assert.ok(rectGap(box, otherBox) >= 7.5,
          id + ' and ' + otherId + ' gap under 8px: ' + rectGap(box, otherBox).toFixed(1) + 'px');
      }
    }
  }
  return geometry;
}

async function checkProfile(name, { width, height, touch, dpr }) {
  const errors = [];
  const result = results[name] = { errors, checks: [] };
  const context = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: dpr,
    isMobile: touch,
    hasTouch: touch,
    userAgent: touch
      ? 'Mozilla/5.0 (Linux; Android 14; ' + (name.startsWith('tcl') ? 'TCL NXTPAPER' : 'Pixel 8') +
        ') AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Mobile Safari/537.36'
      : 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36',
  });
  await context.addInitScript(() => {
    localStorage.setItem('cyberhell.touch', JSON.stringify({ gyroAsked: true }));
    window.deviceCalls = [];
    HTMLElement.prototype.requestFullscreen = async () => { window.deviceCalls.push('fullscreen'); };
    HTMLCanvasElement.prototype.requestPointerLock = function () {
      window.deviceCalls.push('pointer-lock');
      try {
        Object.defineProperty(document, 'pointerLockElement', { configurable: true, value: this });
        document.dispatchEvent(new Event('pointerlockchange'));
      } catch {}
    };
    if (screen.orientation) {
      Object.defineProperty(screen.orientation, 'lock', {
        configurable: true,
        value: async (dir) => { window.deviceCalls.push('lock:' + dir); },
      });
    }
    window.__fakePad = null;
    Object.defineProperty(navigator, 'getGamepads', {
      configurable: true,
      writable: true,
      value: () => (window.__fakePad ? [window.__fakePad] : []),
    });
  });

  const page = await context.newPage();
  page.setDefaultTimeout(60_000);
  watchErrors(page, errors);
  const check = (label) => result.checks.push(label);
  const isPortraitTouch = touch && height > width;

  try {
    await page.goto(gameURL({ touch: touch ? 1 : 0 }), { waitUntil: 'load' });
    await page.waitForFunction(() => window.cyberEngine && window.cyberEngine.player && !window.AcidSplash?.blocking());
    await page.evaluate(() => { const s = document.getElementById('acid-splash'); if (s) s.remove(); });

    assert.equal(await page.locator('#rotate-nudge').count(), 0, 'no #rotate-nudge element in DOM');
    check('no rotate prompt in DOM');

    await page.locator('#start-btn').evaluate((el) => el.click());
    await page.waitForFunction(() => window.cyberEngine?.isRunning === true);
    await page.waitForTimeout(200);

    const calls = await page.evaluate(() => window.deviceCalls);
    if (touch) {
      assert.ok(calls.includes('fullscreen'), 'touch Play requests fullscreen: ' + JSON.stringify(calls));
    } else {
      assert.ok(calls.includes('pointer-lock'), 'desktop Play requests pointer-lock: ' + JSON.stringify(calls));
    }
    assert.ok(!calls.some((c) => c.startsWith('lock:')), 'auto-fullscreen must not lock orientation: ' + JSON.stringify(calls));
    check('auto-fullscreen requested without orientation lock');

    result.geometry = await verifyLayout(page, { portraitSplit: isPortraitTouch });
    check(isPortraitTouch
      ? 'portrait square viewport above bottom band: HUD inside square, controls below >=44px with >=8px gaps'
      : 'layout verified');

    if (isPortraitTouch) {
      await page.locator('[data-act="pause"]').evaluate((el) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch' })));
      await page.waitForFunction(() => window.cyberEngine?.isRunning === false);
      const pauseFit = await page.evaluate(() => {
        const ov = document.getElementById('overlay-screen');
        const btn = document.getElementById('start-btn');
        const r = btn.getBoundingClientRect();
        return {
          scrollHeight: ov.scrollHeight,
          clientHeight: ov.clientHeight,
          resumeRect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height },
          vw: innerWidth,
          vh: innerHeight,
        };
      });
      result.pauseFit = pauseFit;
      assert.ok(pauseFit.scrollHeight <= pauseFit.clientHeight + 1, 'pause overlay overflows: ' + JSON.stringify(pauseFit));
      assert.ok(pauseFit.resumeRect.top >= 0 && pauseFit.resumeRect.bottom <= pauseFit.vh && pauseFit.resumeRect.height >= 44,
        'pause RESUME unreachable: ' + JSON.stringify(pauseFit));
      await page.locator('#start-btn').evaluate((el) => el.click());
      await page.waitForFunction(() => window.cyberEngine?.isRunning === true);
      check('portrait pause overlay fits without overflow and RESUME is reachable');

      // Gamepad active fades touch controls to opacity 0; touch restores them
      await page.evaluate(() => {
        const btns = Array.from({ length: 17 }, () => ({ pressed: false, value: 0 }));
        window.__fakePad = {
          index: 0,
          id: 'Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)',
          mapping: 'standard',
          connected: true,
          axes: [0, 0, 0, 0],
          buttons: btns,
        };
        window.dispatchEvent(new Event('gamepadconnected'));
      });
      await page.waitForTimeout(100);
      await page.evaluate(() => { window.__fakePad.axes = [0, -0.9, 0, 0]; });
      await page.waitForFunction(() => {
        const mc = document.getElementById('mobile-controls');
        const fs = document.getElementById('fs-hud-btn');
        return parseFloat(getComputedStyle(mc).opacity) === 0 && parseFloat(getComputedStyle(fs).opacity) === 0;
      });
      await page.evaluate(() => {
        window.__fakePad.axes = [0, 0, 0, 0];
        document.dispatchEvent(new Event('touchstart', { bubbles: true }));
      });
      await page.waitForFunction(() => parseFloat(getComputedStyle(document.getElementById('mobile-controls')).opacity) > 0.5);
      await page.evaluate(() => { window.__fakePad = null; });
      check('gamepad activity fades touch controls + fullscreen button to opacity 0 and touch restores them');

      if (name === 'phone-portrait') {
        await page.setViewportSize({ width: height, height: width });
        await page.waitForFunction(() => !document.documentElement.classList.contains('portrait-play'));
        const landCanvas = await page.locator('#render-canvas').evaluate((el) => {
          const r = el.getBoundingClientRect();
          return { width: r.width, height: r.height };
        });
        assert.ok(Math.abs(landCanvas.width - height) <= 2 && Math.abs(landCanvas.height - width) <= 2,
          'landscape rotation reflow failed: ' + JSON.stringify(landCanvas));
        await page.setViewportSize({ width, height });
        await page.waitForFunction(() => document.documentElement.classList.contains('portrait-play'));
        result.portraitAfterRotate = await verifyLayout(page, { portraitSplit: true });
        check('mid-level portrait -> landscape -> portrait reflows live without reload');
      }
    }

    assert.deepEqual(errors, []);
    console.log(name + ' PASS');
  } finally {
    await context.close();
  }
}

try {
  const names = process.env.DEVICE_PROFILES?.split(',') ?? Object.keys(profiles);
  for (const name of names) {
    assert.ok(profiles[name], 'Unknown device profile: ' + name);
    await checkProfile(name, profiles[name]);
  }
} finally {
  await writeFile(join(output, 'checks.json'), JSON.stringify(results, null, 2) + '\n');
  await browser.close();
}
