/* ==========================================================================
   cyber-analytics.js : AG-204 bridge between the game and the vendored
   @acidlemon/analytics kit (vendor/acidlemon-kit/analytics/index.js, never
   edited). Emits game_start, level_start, player_death, level_complete and
   run_end to window.dataLayer through the kit.

   Classic script (window.CyberAnalytics) with a CommonJS tail so the node
   tests can require it and drive it with the real kit and a synthetic clock.
   Every call is wrapped so analytics can never touch the game.

   AG-204 rules, and where they live here:
   1. Distinct level_id per place: levelIdFromFile() / levelIdForData().
      Pack manifests reuse "json1".."jsonN" in every pack, so the id is built
      from the whole file path (pack1-json1, pack2-json1 ...). Editor drafts
      get draft-<hash of the map>, never one shared "custom".
   2. Restart ends the run as 'quit': setLevel() abandons an open attempt,
      quitRun() runs before every restart / replay / reload path.
   3. Clock stands still outside live play: sync() calls pause() for every
      state where isPlaying() is false, and re-applies it on a persisted
      pageshow (the kit sets paused = false there).
   ========================================================================== */
(function (root) {
  'use strict';

  var GAME_ID = 'cyberhell';

  function hash(str) {
    var h = 5381;
    for (var i = 0; i < str.length; i++) h = ((h * 33) ^ str.charCodeAt(i)) >>> 0;
    return h.toString(36);
  }

  // Second, independent hash so two drafts almost never collide on 32 bits.
  function hash2(str) {
    var h = 52711;
    for (var i = 0; i < str.length; i++) h = (Math.imul(h, 31) + str.charCodeAt(i) + (h >>> 15)) >>> 0;
    return h.toString(36);
  }

  // Canonical JSON: object keys sorted, so the same level always serialises
  // the same. Covers the whole level (sector geometry included).
  function canonical(v) {
    if (v === null || typeof v !== 'object') return JSON.stringify(v === undefined ? null : v);
    if (Array.isArray(v)) return '[' + v.map(canonical).join(',') + ']';
    return '{' + Object.keys(v).sort().map(function (k) { return JSON.stringify(k) + ':' + canonical(v[k]); }).join(',') + '}';
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/[^a-z0-9_]+/g, '-').replace(/^-+|-+$/g, '');
  }

  // 'levelPacks/pack1/json1.json' -> 'pack1-json1'. Keeps the whole path so two
  // packs that both ship a "json1" stay apart. Long paths get a hash suffix.
  function levelIdFromFile(path) {
    var p = String(path || '').split('#')[0].replace(/^[a-z]+:\/\/[^/]+/i, '');
    p = p.replace(/^\/+/, '').replace(/^levelPacks\//i, '').replace(/\.json(?=$|\?)/i, '');
    var id = slug(p) || 'level';
    if (id.length > 56) id = id.slice(0, 48) + '-' + hash(p).slice(0, 7);
    return id;
  }

  // Pack name for the stage field: the folder holding the file.
  function stageFromFile(path) {
    var p = String(path || '').split(/[?#]/)[0].replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/^\/+/, '').replace(/^levelPacks\//i, '');
    var parts = p.split('/');
    return parts.length > 1 ? slug(parts[0]).slice(0, 40) || 'pack' : 'custom';
  }

  // Maps without a file (boot MAP01, editor drafts, any custom map handed to
  // loadLevel directly). Deterministic per map: same map, same id; two
  // different maps never share one. Hash of the full level data (geometry included); no raw text leaves the page.
  function levelIdForData(data, isBoot) {
    if (isBoot) return 'map01';
    var canon = canonical(data == null ? null : data);
    return 'draft-' + hash(canon) + hash2(canon);
  }

  // Last input source the player actually used: 'touch' | 'gamepad' | 'keyboard'.
  function createInputTracker(win, getDefault) {
    var last = null;
    function set(mode) { last = mode; }
    function listen(type, fn) {
      try { if (win && win.addEventListener) win.addEventListener(type, fn, true); } catch (e) { /* ignore */ }
    }
    listen('keydown', function () { set('keyboard'); });
    listen('mousedown', function (e) { if (!e || !e.pointerType) set('keyboard'); });
    listen('pointerdown', function (e) {
      if (!e) return;
      if (e.pointerType === 'touch' || e.pointerType === 'pen') set('touch');
      else if (e.pointerType === 'mouse') set('keyboard');
    });
    listen('touchstart', function () { set('touch'); });
    return {
      get: function () {
        if (last) return last;
        try { var d = getDefault && getDefault(); if (d) return d; } catch (e) { /* ignore */ }
        return undefined;
      },
      set: set,
      // pad.state shape from js/acid-gamepad.js: { buttons:{}, move:{mag}, rightStick:{mag} }
      notePad: function (state) {
        try {
          if (!state) return;
          var on = (state.move && state.move.mag > 0) || (state.rightStick && state.rightStick.mag > 0);
          if (!on && state.buttons) for (var k in state.buttons) { if (state.buttons[k]) { on = true; break; } }
          if (on) set('gamepad');
        } catch (e) { /* ignore */ }
      }
    };
  }

  function safe(fn) {
    return function () {
      try { return fn.apply(this, arguments); } catch (e) { return undefined; }
    };
  }

  /* kit: the object createAnalytics() returned (or null: bridge is a no-op).
     opts.isPlaying(): true only while live gameplay is running.
     opts.win: window for pagehide / pageshow. */
  function createBridge(kit, opts) {
    opts = opts || {};
    var isPlaying = opts.isPlaying || function () { return false; };
    var runActive = false;       // a run_end is still owed
    var attemptOpen = false;     // level_start sent, level_complete/death not yet
    var loadPending = false;     // a level is being fetched / built
    var level = null;            // { id, stage, ordinal }
    var maxOrdinal = 0;
    var left = null;

    function maxValues() { return maxOrdinal > 0 ? { maxLevel: maxOrdinal } : {}; }

    var bridge = {
      kit: kit,
      get runActive() { return runActive; },
      get attemptOpen() { return attemptOpen; },
      get levelId() { return level && level.id; },

      // A level fetch has started: nothing may start against the old level.
      loadStarted: safe(function () { loadPending = true; bridge.sync(); }),
      loadFailed: safe(function () { loadPending = false; bridge.sync(); }),

      // Rule 2: leaving the run for any restart / retry / reload path.
      quitRun: safe(function () {
        if (!kit) return;
        if (runActive) kit.end('quit', maxValues());
        runActive = false;
        attemptOpen = false;
        maxOrdinal = 0;
      }),

      // A level finished building. A fresh level while an attempt is open
      // means the player abandoned it (reload from the pause menu, pack
      // switch, replay): that run ends as 'quit' before the next one starts.
      setLevel: safe(function (id, stage, ordinal) {
        if (attemptOpen) bridge.quitRun();
        level = { id: id, stage: stage, ordinal: ordinal };
        loadPending = false;
        bridge.sync();
      }),

      // Rule 3. Called on every state change, and again on bfcache restore.
      sync: safe(function () {
        if (!kit) return;
        var playing = !!isPlaying() && !loadPending;
        if (playing) {
          if (level) {
            if (!runActive) { kit.start(); runActive = true; }
            if (!attemptOpen) {
              kit.levelStart({ levelId: level.id, stage: level.stage });
              attemptOpen = true;
              if (level.ordinal > maxOrdinal) maxOrdinal = level.ordinal;
            }
          }
          kit.resume();
        } else {
          kit.pause();
        }
      }),

      // Reached the exit. final: no level follows, so the run is a victory.
      levelComplete: safe(function (final, score) {
        if (!kit || !attemptOpen) return;
        kit.levelComplete({ levelId: level.id, score: score });
        attemptOpen = false;
        if (final) { kit.end('victory', maxValues()); runActive = false; maxOrdinal = 0; }
      }),

      // The player lost: one player_death, then the run is over.
      gameOver: safe(function (cause) {
        if (!kit || !attemptOpen) return;
        kit.death({ causeOfDeath: cause || 'combat', checkpointOrZone: level.id });
        kit.end('game_over', maxValues());
        runActive = false;
        attemptOpen = false;
        maxOrdinal = 0;
      })
    };

    var win = opts.win;
    if (win && win.addEventListener) {
      // The kit's own pagehide listener (registered first) has already ended
      // the run as 'quit'. Remember what we owed so a bfcache return, where
      // the kit starts a new run in the same level, keeps our flags honest.
      safe(function () {
        win.addEventListener('pagehide', function () {
          left = runActive ? { attempt: attemptOpen } : null;
          runActive = false;
          attemptOpen = false;
        });
        win.addEventListener('pageshow', function (e) {
          if (!e || !e.persisted) return;
          if (left) { runActive = true; attemptOpen = left.attempt; }
          left = null;
          // The kit reset paused = false on this restore. Recompute the live
          // state and re-apply pause() for every non-playing screen.
          if (kit) { if (isPlaying() && !loadPending) kit.resume(); else kit.pause(); }
        });
      })();
    }
    return bridge;
  }

  var api = {
    GAME_ID: GAME_ID,
    createBridge: createBridge,
    createInputTracker: createInputTracker,
    levelIdFromFile: levelIdFromFile,
    stageFromFile: stageFromFile,
    levelIdForData: levelIdForData
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (root && root.document) {
    root.CyberAnalytics = api;
    root.CyberAnalytics.input = createInputTracker(root, function () { return root.CYBER_TOUCH ? 'touch' : 'keyboard'; });
  }
})(typeof window !== 'undefined' ? window : this);
