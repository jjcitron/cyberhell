/**
 * touch-controls.test.mjs â€” structural gates for the GDK touch-controls pass.
 *   node --test tests/touch-controls.test.mjs
 *
 * Parses index.html (no browser). These prove the six gaps landed and that
 * the auto-fullscreen methods and gamepad script were not edited.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
const gamepad = readFileSync(join(ROOT, 'js/cyber-gamepad.js'), 'utf8');

const TOGGLE_FS = `  toggleFullscreen() {
    const doc = document;
    const el = doc.documentElement;
    const exit = doc.exitFullscreen || doc.webkitExitFullscreen;
    if (doc.fullscreenElement || doc.webkitFullscreenElement) { if (exit) exit.call(doc); return; }
    if (!(el.requestFullscreen || el.webkitRequestFullscreen)) {
      // iPhone Safari has no Fullscreen API for pages; a home-screen install runs full screen.
      this.showHudMessage('FULL SCREEN: SHARE > ADD TO HOME SCREEN, THEN LAUNCH FROM THERE');
      const sub = document.getElementById('overlay-subtitle');
      if (sub && !this.isRunning) sub.innerText = 'FULL SCREEN ON IPHONE: SHARE > ADD TO HOME SCREEN';
      return;
    }
    this.enterLandscapeFullscreen();
  }`;

const ENTER_FS = `  enterLandscapeFullscreen() {
    try {
      const el = document.documentElement;
      const request = el.requestFullscreen || el.webkitRequestFullscreen;
      if (!document.fullscreenElement && !document.webkitFullscreenElement && request) {
        const req = request.call(el, { navigationUI: 'hide' });
        if (req && req.catch) req.catch(function () {});
      }
    } catch (err) {
      /* unsupported: continue in tab */
    }
  }`;

test('auto-fullscreen requests fullscreen without orientation lock', () => {
  // Normalize CRLF so the literal matches either checkout.
  const norm = html.replace(/\r\n/g, '\n');
  assert.ok(norm.includes(TOGGLE_FS), 'toggleFullscreen body changed');
  assert.ok(norm.includes(ENTER_FS), 'enterLandscapeFullscreen body changed');
  assert.doesNotMatch(norm, /screen\.orientation\.lock/, 'auto-fullscreen must never call screen.orientation.lock');
});

test('portrait is a playable split layout (square viewport above + bottom band), no rotate prompt', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // Controls show for any html.touch, not only landscape.
  assert.match(norm, /html\.touch #mobile-controls \{ display: block; \}/);
  assert.equal((norm.match(/@media \(orientation: landscape\)[\s\S]*html\.touch #mobile-controls \{ display: block; \}/) || []).length, 0,
    'mobile-controls must not be landscape-only');
  // No rotate wall or landscape-preferred nudge.
  assert.doesNotMatch(norm, /id="rotate-nudge"/);
  assert.doesNotMatch(norm, /LANDSCAPE PREFERRED/);
  assert.doesNotMatch(norm, /ROTATE TO LANDSCAPE/);
  assert.doesNotMatch(norm, /ROTATE BACK TO LANDSCAPE/);
  // Portrait square viewport + dedicated bottom band and lefty mirrors.
  assert.match(norm, /html\.touch\.portrait-play \{[\s\S]*--play-size:/);
  assert.match(norm, /html\.touch\.portrait-play canvas#render-canvas[\s\S]*width:\s*var\(--play-size\);[\s\S]*height:\s*var\(--play-size\);/);
  assert.match(norm, /html\.touch\.portrait-play #mobile-controls \{[\s\S]*top:\s*var\(--band-top\);/);
  assert.match(norm, /html\.touch\.portrait-play #tc-fire \{/);
  assert.match(norm, /html\.touch\.portrait-play #mobile-controls\.lefty #tc-fire \{ right: auto; left: max\(88px/);
  assert.match(norm, /html:has\(#mobile-controls\.cyber-pad-touch-faded\) #fs-hud-btn/);
  assert.match(norm, /html\.touch\.portrait-play #overlay-screen\.mode-pause/);
  assert.match(norm, /syncPortraitLayout\(\)/);
  assert.match(norm, /resizeViewport\(\)/);
});

test('fire pad is inset toward center and lefty stays in sync', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // Landscape (default) rule only — do not greedily scan past this block.
  const fireRule = norm.match(/#tc-fire \{([^}]+)\}/);
  assert.ok(fireRule, '#tc-fire rule missing');
  assert.match(fireRule[1], /right:\s*148px/);
  assert.doesNotMatch(fireRule[1], /right:\s*96px/);
  assert.match(norm, /#mobile-controls\.lefty #tc-fire \{ right: auto; left: 148px; \}/);
  assert.doesNotMatch(norm, /#mobile-controls\.lefty #tc-fire \{ right: auto; left: 96px; \}/);
  // Portrait split band also insets fire (88px) and mirrors lefty.
  assert.match(norm, /html\.touch\.portrait-play #tc-fire \{[\s\S]*?right:\s*max\(88px/);
  assert.match(norm, /html\.touch\.portrait-play #mobile-controls\.lefty #tc-fire \{ right: auto; left: max\(88px/);
});

test('haptics: fire start, successful use, damage taken; try/catch; reduced motion', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /haptic\(kind\)/);
  assert.match(norm, /prefers-reduced-motion:\s*reduce/);
  assert.match(norm, /navigator\.vibrate/);
  assert.match(norm, /this\.haptic\('fire'\)/);
  assert.match(norm, /this\.haptic\('use'\)/);
  assert.match(norm, /this\.haptic\('hit'\)/);
  // haptic body is wrapped in try/catch
  const m = norm.match(/haptic\(kind\) \{([\s\S]*?)\n  \}/);
  assert.ok(m, 'haptic method missing');
  assert.match(m[1], /try\s*\{/);
  assert.match(m[1], /catch/);
  // successful use only (flag), not on every interact() call
  assert.match(norm, /if \(used\) this\.haptic\('use'\)/);
});

test('one-time tilt-to-aim prompt exists, is never required, and falls back', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /id="tc-gyro-prompt"/);
  assert.match(norm, /TILT TO AIM\?/);
  assert.match(norm, /id="tc-gyro-yes"/);
  assert.match(norm, /id="tc-gyro-no"/);
  assert.match(norm, /maybeOfferGyroPrompt\(/);
  assert.match(norm, /gyroAsked/);
  assert.match(norm, /LOOK PAD AIMS FOR YOU/);
  // Default is still off
  assert.match(norm, /gyro: false, gyroAsked: false/);
});

test('idle fade and optional first-map fire-then-jump highlight', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /#mobile-controls\.idle \.tc-pad/);
  assert.match(norm, /pingTouchChrome\(/);
  assert.match(norm, /maybeTouchOnboard\(/);
  assert.match(norm, /tc-hint-pulse/);
  assert.match(norm, /cyberhell\.touch\.coached/);
});

test('tab-hide pause is still wired (visibilitychange + pagehide)', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /document\.addEventListener\('visibilitychange'/);
  assert.match(norm, /PAUSED IN BACKGROUND/);
  assert.match(norm, /window\.addEventListener\('pagehide'/);
});

test('tappable targets declare at least 48px', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /\.tc-pad \{[\s\S]*min-width: 48px;\s*min-height: 48px;/);
  assert.match(norm, /\.tc-icon \{[\s\S]*min-width: 48px;\s*min-height: 48px;/);
  assert.match(norm, /#fs-hud-btn \{[\s\S]*width: 48px; height: 48px;/);
  assert.match(norm, /#tc-lock \{[\s\S]*width: 48px; height: 48px;/);
  assert.match(norm, /#tc-gyro-prompt button \{[\s\S]*min-width: 48px;\s*min-height: 48px;/);
  assert.match(norm, /height: 100dvh/);
  assert.match(norm, /env\(safe-area-inset-top/);
});

test('desktop pointer-lock start path and gamepad mappings are unchanged', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // The pointer-lock startRun branch must still exist verbatim in spirit.
  assert.match(norm, /Pointer lock is desktop-only/);
  assert.match(norm, /this\.canvas\.requestPointerLock\(\)/);
  assert.match(norm, /this\.padCtl = window\.CyberGamepad \? window\.CyberGamepad\.attach\(this\) : null/);
  // Controller mappings must remain in their established positions and the public API must remain stable.
  assert.match(gamepad, /Left stick \/ D-pad\s+move/);
  assert.match(gamepad, /X \/ Square\s+fire/);
  assert.match(gamepad, /A \/ Cross\s+jump/);
  assert.match(gamepad, /RB\s+fire/);
  assert.match(gamepad, /Y \/ LB\s+use \/ open/);
  assert.match(gamepad, /RT \/ LT\s+next \/ prev weapon/);
  assert.match(gamepad, /B \/ Circle\s+back/);
  assert.match(gamepad, /View \/ Share\s+automap/);
  assert.match(gamepad, /Start\s+pause \/ resume/);
  assert.match(gamepad, /root\.CyberGamepad = \{ attach: attach \}/);
});

test('live-check marker is present', () => {
  assert.match(html, /touch-controls-prod-20261111/);
  assert.match(html, /touch-feel-prod-20261111/);
  assert.match(html, /touch-v3-20261111/);
});

test('Play click auto-enters fullscreen on touch only, before any other work', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // The START/RESUME listener calls autoEnterFullscreen as its first statement.
  const click = norm.match(/startBtn\.addEventListener\('click', \(\) => \{([\s\S]*?)\n    \}\);/);
  assert.ok(click, 'startBtn click handler missing');
  const body = click[1].replace(/^\s*\/\/.*$/gm, '').trimStart();
  assert.ok(body.startsWith('this.autoEnterFullscreen();'), `auto-enter must be the first statement in the Play click, got: ${body.slice(0, 120)}`);
  assert.match(body, /this\.startRun\(\)/);
  // Helper is phones-only, silent, delegates to the existing robust enter.
  const helper = norm.match(/autoEnterFullscreen\(\) \{([\s\S]*?)\n  \}/);
  assert.ok(helper, 'autoEnterFullscreen helper missing');
  assert.match(helper[1], /if \(!this\.isTouch\) return;/);
  assert.match(helper[1], /try\s*\{/);
  assert.match(helper[1], /catch/);
  assert.match(helper[1], /this\.enterLandscapeFullscreen\(\)/);
  assert.match(helper[1], /autostart/);
  // Manual button still wired to toggleFullscreen, not replaced.
  assert.match(norm, /fsBtn\.addEventListener\('click', toggleFs\)/);
  assert.match(norm, /const toggleFs = \(e\) => \{ e\.preventDefault\(\); this\.toggleFullscreen\(\); \}/);
  // Desktop startRun pointer-lock path does not call auto-enter.
  const start = norm.match(/startRun\(\) \{([\s\S]*?)\n    this\.resumeRun\(\);\n    return;/);
  if (start) {
    assert.doesNotMatch(start[1], /autoEnterFullscreen|enterLandscapeFullscreen/);
  }
  // REPLAY also auto-enters inside its click.
  assert.match(norm, /endReplayBtn\.addEventListener\('click', \(\) => \{ this\.autoEnterFullscreen\(\); this\.replayCurrentLevel\(\); \}\)/);
});

test('JUMP sits centered under FIRE, USE stays in the outer-right corner', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // Landscape: FIRE is raised to leave a 12px + 70px JUMP + 10px gap under it.
  // JUMP is horizontally centered on FIRE (Crossfire d-bottom placement).
  const fireRule = norm.match(/#tc-fire \{([^}]+)\}/);
  assert.ok(fireRule, '#tc-fire rule missing');
  assert.match(fireRule[1], /bottom:\s*calc\(12px \+ 70px \+ 10px\)/);
  assert.doesNotMatch(fireRule[1], /bottom:\s*22px/);
  assert.doesNotMatch(fireRule[1], /bottom:\s*32%/);
  assert.doesNotMatch(fireRule[1], /bottom:\s*19%/);
  assert.match(norm, /#tc-jump \{ right: calc\(148px \+ \(116px - 70px\) \/ 2\); bottom: 12px;/);
  assert.match(norm, /#tc-use  \{ right: 14px; bottom: 12px;/);
  assert.match(norm, /#tc-melee \{ right: calc\(148px \+ \(116px - 64px\) \/ 2\); bottom: calc\(12px \+ 70px \+ 10px \+ 116px \+ 10px\);/);
  // Portrait split band: same stack with >=8px gaps inside dedicated bottom band.
  assert.match(norm, /html\.touch\.portrait-play #tc-fire \{[\s\S]*?bottom:\s*calc\(var\(--band-pad-b\) \+ 74px\)/);
  assert.match(norm, /html\.touch\.portrait-play #tc-jump \{[\s\S]*?bottom:\s*var\(--band-pad-b\);/);
  assert.match(norm, /html\.touch\.portrait-play #tc-use \{[\s\S]*?bottom:\s*var\(--band-pad-b\);/);
  assert.match(norm, /html\.touch\.portrait-play #tc-melee \{[\s\S]*?bottom:\s*calc\(var\(--band-pad-b\) \+ 186px\);/);
  // Lefty still only mirrors the horizontal axis; bottoms come from the same rules.
  assert.match(norm, /#mobile-controls\.lefty #tc-fire \{ right: auto; left: 148px; \}/);
  assert.match(norm, /#mobile-controls\.lefty #tc-jump \{ right: auto; left: calc\(148px \+ \(116px - 70px\) \/ 2\); \}/);
  assert.match(norm, /html\.touch\.portrait-play #mobile-controls\.lefty #tc-fire \{ right: auto; left: max\(88px/);
  assert.match(norm, /html\.touch\.portrait-play #mobile-controls\.lefty #tc-jump \{ right: auto; left: max\(104px/);
});

test('dead-end banner is tappable on touch and keeps desktop hold-E copy', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /id="hud-deadend"/);
  assert.match(norm, /DEAD END — TAP TO EXTRACT/);
  assert.match(norm, /DEAD END — HOLD \[E\] TO EXTRACT/);
  // Touch banner sits above the look surface and only accepts taps while shown.
  assert.match(norm, /html\.touch #hud-deadend \{[\s\S]*?z-index:\s*21;/);
  assert.match(norm, /html\.touch #hud-deadend\.is-on \{[\s\S]*?pointer-events:\s*auto;/);
  assert.match(norm, /bindDeadEndExtract\(\)/);
  assert.match(norm, /this\.bindDeadEndExtract\(\);/);
  assert.match(norm, /CyberTraversal\.extract\(this\)/);
  // Desktop default from the traversal net is unchanged.
  const trav = readFileSync(join(ROOT, 'js/cyber-traversal.js'), 'utf8');
  assert.match(trav, /return 'DEAD END — HOLD \[E\] TO EXTRACT';/);
  // The HUD rewrites that exact string only on touch; other messages pass through.
  assert.match(norm, /if \(touch && msg === 'DEAD END — HOLD \[E\] TO EXTRACT'\) text = 'DEAD END — TAP TO EXTRACT';/);
});

test('gyro up/down is a separate persisted setting defaulting to 48% of yaw', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /gyroPitch: 48/);
  assert.match(norm, /id="tc-set-gyro-pitch"/);
  assert.match(norm, /GYRO UP\/DOWN/);
  assert.match(norm, /bind\('tc-set-gyro-pitch', 'gyroPitch'/);
  assert.match(norm, /CyberTouchGyro/);
  assert.match(norm, /lookDeltas\(/);
  // The helper is loaded as a classic script (and as a Node module).
  assert.match(norm, /src="js\/cyber-touch-gyro\.js"/);
  // Auto-fullscreen and gamepad wiring must still be present.
  assert.match(norm, /this\.autoEnterFullscreen\(\);/);
});

test('standard controller layout is an opt-in, persisted, and routes through the existing pad map', () => {
  const norm = html.replace(/\r\n/g, '\n');
  assert.match(norm, /id="touch-std"/);
  assert.match(norm, /id="std-a"/);
  assert.match(norm, /id="std-b"/);
  assert.match(norm, /id="std-x"/);
  assert.match(norm, /id="std-y"/);
  assert.match(norm, /id="std-lb"/);
  assert.match(norm, /id="std-rb"/);
  assert.match(norm, /id="std-lt"/);
  assert.match(norm, /id="std-rt"/);
  assert.match(norm, /id="std-lstick"/);
  assert.match(norm, /id="std-rstick"/);
  assert.match(norm, /id="std-start"/);
  assert.match(norm, /id="std-select"/);
  assert.match(norm, /id="std-du"/);
  assert.match(norm, /STANDARD CONTROLLER/);
  assert.match(norm, /id="tc-set-layout-std"/);
  assert.match(norm, /id="tc-set-ctrl-size"/);
  assert.match(norm, /layout: 'game', ctrlSize: 100/);
  assert.match(norm, /_installVirtualPad/);
  assert.match(norm, /_asGamepad/);
  assert.match(norm, /mapping: 'standard'/);
  // Xbox colours and lefty mirrors.
  assert.match(norm, /#3ddc84/);
  assert.match(norm, /#e81123/);
  assert.match(norm, /layout-std/);
  assert.match(norm, /lefty \.std-cluster\.left/);
  // L3 / R3 / Home unused — not in the DOM.
  assert.doesNotMatch(norm, /id="std-l3"/);
  assert.doesNotMatch(norm, /id="std-r3"/);
  assert.doesNotMatch(norm, /id="std-home"/);
});

test('drag-to-look is bound on every right-side action button', () => {
  const norm = html.replace(/\r\n/g, '\n');
  // Fire already looked; jump / use / melee / weapon arrows now do too.
  assert.match(norm, /act === 'use'/);
  assert.match(norm, /act === 'melee'/);
  assert.match(norm, /act === 'jump'/);
  assert.match(norm, /act === 'wprev'/);
  assert.match(norm, /act === 'wnext'/);
  assert.match(norm, /role: 'look'/);
  // Pause / settings / map are not in the GoldenEye look list (they only fire touchAction).
  const lookActs = norm.match(/act === 'use' \|\| act === 'melee' \|\| act === 'jump' \|\| act === 'wprev' \|\| act === 'wnext'/);
  assert.ok(lookActs, 'look-act list');
  assert.ok(!/pause|settings|map|autofire/.test(lookActs[0]));
});
