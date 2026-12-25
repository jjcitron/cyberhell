// AG-204: run analytics. Drives the real vendored kit with a synthetic clock.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createAnalytics } from '../vendor/acidlemon-kit/analytics/index.js';

const require = createRequire(import.meta.url);
const CA = require('../js/cyber-analytics.js');
const read = (p) => fs.readFileSync(new URL('../' + p, import.meta.url), 'utf8');

function world({ host = 'cyberhell.acidlemon.com', webdriver = false, search = '' } = {}) {
  const listeners = {};
  const on = (t, fn) => { (listeners[t] ||= []).push(fn); };
  const win = { dataLayer: [], addEventListener: on };
  win.document = { hidden: false, scripts: [], addEventListener: on, head: { appendChild() {} } };
  const w = { clock: 0 };
  const env = {
    window: win, now: () => w.clock,
    location: { hostname: host, protocol: 'https:', search, href: 'https://' + host + '/' },
    navigator: { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/129', webdriver, maxTouchPoints: 0 }
  };
  const kit = createAnalytics({ gameId: 'cyberhell', env });
  const fire = (t, e = {}) => (listeners[t] || []).forEach((fn) => fn(e));
  const events = () => win.dataLayer.filter((d) => d.event);
  return { win, w, kit, fire, events, env };
}

function game(opts) {
  const W = world(opts);
  const state = { playing: false };
  const bridge = CA.createBridge(W.kit, { win: W.win, isPlaying: () => state.playing });
  const setPlaying = (v) => { state.playing = v; bridge.sync(); };
  return { ...W, bridge, state, setPlaying };
}

test('vendored kit is byte-identical to the canonical source', () => {
  const text = read('vendor/acidlemon-kit/analytics/index.js').replace(/\r\n/g, '\n');
  assert.equal(crypto.createHash('sha256').update(text).digest('hex'), '9e31d34a534d03422f5fefa58ec70bcfc5be86aa60ee411cad169dd07243924e');
  const m = JSON.parse(read('vendor/acidlemon-kit/MANIFEST.json'));
  assert.equal(m['analytics/index.js'].sha256, '9e31d34a534d03422f5fefa58ec70bcfc5be86aa60ee411cad169dd07243924e');
  assert.equal(m['analytics/index.js'].commit, '46d7d07033b8b580fbe6898f7fbbb1212c8240b0');
});

test('all five events fire with valid payloads and game_id cyberhell', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  g.w.clock = 20000;
  g.bridge.gameOver('hitscan');
  const e = g.events();
  assert.deepEqual(e.map((x) => x.event), ['game_start', 'level_start', 'player_death', 'run_end']);
  for (const x of e) { assert.equal(x.game_id, 'cyberhell'); assert.equal(x.build_env, 'prod'); }
  assert.equal(e[1].level_id, 'pack1-json1');
  assert.equal(e[2].cause_of_death, 'hitscan');
  assert.equal(e[2].checkpoint_or_zone, 'pack1-json1');
  assert.equal(e[3].reason, 'game_over');

  const h = game();
  h.bridge.setLevel('pack1-json2', 'pack1', 2);
  h.setPlaying(true);
  h.w.clock = 7000;
  h.bridge.levelComplete(true);
  const names = h.events().map((x) => x.event);
  assert.deepEqual(names, ['game_start', 'level_start', 'level_complete', 'run_end']);
  assert.equal(h.events()[2].duration_sec, 7);
  assert.equal(h.events()[3].reason, 'victory');
  assert.equal(h.events()[3].max_level, 2);
});

test('rule 1: every shipped level file gets its own level_id', () => {
  const ids = new Map();
  const packs = JSON.parse(read('levelPacks/packs.json'));
  let total = 0;
  for (const p of packs) {
    for (const item of JSON.parse(read(p.manifest))) {
      const id = CA.levelIdFromFile(item.file);
      assert.ok(id.length > 0 && id.length <= 60, id);
      assert.ok(!ids.has(id), `${id} used by ${item.file} and ${ids.get(id)}`);
      ids.set(id, item.file);
      total++;
    }
  }
  assert.ok(total > 100);
  // the same "json1" in different packs must not collapse
  assert.notEqual(CA.levelIdFromFile('levelPacks/pack1/json1.json'), CA.levelIdFromFile('levelPacks/pack2/json1.json'));
  assert.equal(CA.levelIdFromFile('levelPacks/pack1/json1.json'), 'pack1-json1');
});

test('rule 1: custom maps get distinct deterministic ids, never one shared "custom"', () => {
  const a = { name: 'A', sectors: [1], walls: [{ x: 1 }], entities: [], playerSpawn: { pos: [0, 0, 0] } };
  const b = { name: 'B', sectors: [1], walls: [{ x: 2 }], entities: [], playerSpawn: { pos: [0, 0, 0] } };
  const c = { ...a, walls: [{ x: 1 }, { x: 9 }] };
  const ida = CA.levelIdForData(a), idb = CA.levelIdForData(b), idc = CA.levelIdForData(c);
  assert.equal(new Set([ida, idb, idc, 'map01']).size, 4);
  assert.equal(CA.levelIdForData(JSON.parse(JSON.stringify(a))), ida);
  assert.equal(CA.levelIdForData(a, true), 'map01');
  assert.ok(!/custom$/.test(ida));
});

test('rule 1: editor drafts differing only in sector geometry get different ids, same draft same id', () => {
  const mk = (x) => ({ name: 'Draft', sectors: [{ floor: 0, polys: [[[x, 2], [3, 4], [5, 6]]] }], walls: [{ x: 1 }], entities: [{ t: 'a' }], playerSpawn: { pos: [0, 0, 0] } });
  const a = CA.levelIdForData(mk(1)), b = CA.levelIdForData(mk(1.1));
  assert.notEqual(a, b);
  assert.equal(CA.levelIdForData(mk(1)), a);
  assert.equal(CA.levelIdForData(JSON.parse(JSON.stringify(mk(1)))), a);
  assert.match(a, /^draft-[a-z0-9]+$/);
  assert.ok(!a.includes('Draft'));
});

test('rule 3: the clock stands still while the automap is open, incl. persisted pageshow', () => {
  const h = (() => {
    const W = world();
    const st = { playing: false, map: false };
    const br = CA.createBridge(W.kit, { win: W.win, isPlaying: () => st.playing && !st.map });
    br.setLevel('pack1-json1', 'pack1', 1);
    st.playing = true; br.sync();
    return { W, st, br };
  })();
  h.W.w.clock += 3000;                       // 3 s live
  h.st.map = true; h.br.sync();              // map opened
  h.W.w.clock += 20000;
  h.W.fire('pagehide');
  h.W.fire('pageshow', { persisted: true }); // restored with the map still open
  h.W.w.clock += 5000;                       // must not count
  h.st.map = false; h.br.sync();             // map closed, live again
  h.W.w.clock += 2000;
  h.br.levelComplete(false);
  assert.equal(h.W.events().at(-1).event, 'level_complete');
  assert.equal(h.W.events().at(-1).duration_sec, 2);
  const html = read('index.html');
  assert.match(html, /isAutomapOpen\(\)\) return false;/);
  assert.match(html, /toggleAutomap\(\) \{[\s\S]*?this\.analyticsSync\(\);[\s\S]*?\n  \}/);
});

test('rule 2: replay, reload from the pause menu and restart each end the run as quit first', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  // pause menu -> load another level mid-attempt
  g.setPlaying(false);
  g.bridge.setLevel('pack1-json2', 'pack1', 2);
  g.setPlaying(true);
  let n = g.events().map((x) => x.event + (x.reason ? ':' + x.reason : ''));
  assert.deepEqual(n, ['game_start', 'level_start', 'run_end:quit', 'game_start', 'level_start']);
  // replay after clearing the level
  g.bridge.levelComplete(false);
  g.bridge.quitRun();
  g.bridge.setLevel('pack1-json2', 'pack1', 2);
  g.setPlaying(true);
  n = g.events().map((x) => x.event + (x.reason ? ':' + x.reason : ''));
  assert.deepEqual(n.slice(5), ['level_complete', 'run_end:quit', 'game_start', 'level_start']);
  // every run_end quit comes before the next game_start
  let open = 0;
  for (const x of g.events()) {
    if (x.event === 'game_start') { assert.equal(open, 0); open = 1; }
    if (x.event === 'run_end') open = 0;
  }
});

test('next level after a clear keeps the same run, a mid-level reload quits it', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  g.bridge.levelComplete(false);
  g.setPlaying(false);
  g.bridge.setLevel('pack1-json2', 'pack1', 2);
  g.setPlaying(true);
  assert.deepEqual(g.events().map((x) => x.event), ['game_start', 'level_start', 'level_complete', 'level_start']);
  assert.equal(g.events().at(-1).level_id, 'pack1-json2');
});

test('rule 3: the run clock stands still in menus, overlays and level loads', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  g.w.clock += 10000;          // 10 s of play
  g.setPlaying(false);         // pause menu
  g.w.clock += 100000;
  g.setPlaying(true);
  g.w.clock += 5000;           // 5 s of play
  g.bridge.loadStarted();      // next level loading card
  g.w.clock += 60000;
  g.bridge.loadFailed();
  g.w.clock += 2000;           // 2 s of play
  g.bridge.levelComplete(true);
  const done = g.events().find((x) => x.event === 'level_complete');
  assert.equal(done.duration_sec, 17);
  assert.equal(g.events().find((x) => x.event === 'run_end').session_duration_sec, 17);
});

test('rule 3: bfcache restore re-applies pause when not playing', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  g.w.clock += 4000;
  g.setPlaying(false);         // paused behind the PAUSED card, as the engine does on pagehide
  g.fire('pagehide');
  g.fire('pageshow', { persisted: true });
  g.w.clock += 90000;          // time passes on the pause card after restore
  g.setPlaying(true);
  g.w.clock += 3000;
  g.bridge.levelComplete(false);
  const names = g.events().map((x) => x.event + (x.reason ? ':' + x.reason : ''));
  assert.deepEqual(names, ['game_start', 'level_start', 'run_end:quit', 'game_start', 'level_start', 'level_complete']);
  assert.equal(g.events().at(-1).duration_sec, 3);
  assert.equal(g.bridge.runActive, true);
});

test('rule 3: bfcache restore while playing keeps the clock running', () => {
  const g = game();
  g.bridge.setLevel('pack1-json1', 'pack1', 1);
  g.setPlaying(true);
  g.fire('pagehide');
  g.fire('pageshow', { persisted: true });
  g.w.clock += 6000;
  g.bridge.levelComplete(false);
  assert.equal(g.events().at(-1).duration_sec, 6);
});

test('noise gate mutes localhost, webdriver and ?dev', () => {
  for (const o of [{ host: 'localhost' }, { host: '127.0.0.1' }, { webdriver: true }, { search: '?dev=1' }]) {
    const g = game(o);
    g.bridge.setLevel('pack1-json1', 'pack1', 1);
    g.setPlaying(true);
    assert.ok(g.kit.mutedBy, JSON.stringify(o));
    assert.equal(g.win.dataLayer.length, 0);
    assert.ok(g.kit.log.length >= 2, 'still logged locally');
  }
  assert.equal(game().kit.mutedBy, null);
});

test('input tracker follows the last device used', () => {
  const l = {};
  const win = { addEventListener: (t, f) => { l[t] = f; } };
  const t = CA.createInputTracker(win, () => 'keyboard');
  assert.equal(t.get(), 'keyboard');
  l.pointerdown({ pointerType: 'touch' });
  assert.equal(t.get(), 'touch');
  t.notePad({ buttons: { a: true }, move: { mag: 0 }, rightStick: { mag: 0 } });
  assert.equal(t.get(), 'gamepad');
  l.keydown({});
  assert.equal(t.get(), 'keyboard');
});

test('index.html wiring: no raw reloads, live-play flag drives the clock, GTM loaded once', () => {
  const html = read('index.html');
  assert.equal((html.match(/window\.location\.reload\(\)/g) || []).length, 1, 'only restartPage reloads');
  assert.match(html, /set isRunning\(v\)[^}]*analyticsSync\(\)/);
  assert.match(html, /kit\.loadGtm\(\)/);
  assert.ok(!/googletagmanager\.com\/gtm\.js/.test(html), 'no hand-written GTM snippet to double load');
  assert.match(html, /vendor\/acidlemon-kit\/analytics\/index\.js/);
  assert.match(html, /gameId: 'cyberhell'/);
});
