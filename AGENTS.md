<!-- operating-manual:startup:begin -->
## Operating manual startup adapter
Read `loop/policy/STARTUP.md`, then `loop/policy/SHARED.md` from the repository root.
Read `loop/policy/ROUTING.md` when selecting workers or crossing providers.
Use the read-only preflight for claim-history summaries; never dump full host boards or ledgers into model context.
Those policies override only obsolete shared process, model, or budget defaults; local project safety and product laws remain in force.
Discover `AGENTS.md`, `CLAUDE.md`, `CODEX.md`, `GROK.md`, `GEMINI.md`, and `.github/copilot-instructions.md` when present, then follow `ROUTING.md`, `loop/coordination.md`, `loop/contract.md`, and the existing `loop/guardrails/verify.sh` or `verify.ps1` gate.
Check the nearest nested `AGENTS.md` before working in a subtree and use the existing claims/coordination references for shared files.
This is the native repository entrypoint adapter.
<!-- operating-manual:startup:end -->

# Cyberhell: handover for AI agents
<!-- studio-kit:begin (managed by acidlemon-games/studio-kit; edit there, not here) -->
Read first, always: this file. Then only the docs/agent file your task touches. Never read every file "to get context".
Also follow loop/policy/STARTUP.md (operating manual) and the Acidlemon studio workflow.
Tool order: Codex-first per acidlemon-studio-workflow section 3 overrides the operating manual's "Claude remains the primary orchestrator" line in Acidlemon repos (Joel 2026-12-01).

## Who you're working for
- Joel designs and plays; he doesn't read the code. Plain words, answer first, 5 lines max.
- Show, don't claim: stills/video for anything visual, tests and numbers for the rest. Say what you couldn't check.
- Ask only when it's Joel's call (looks, balance, lore, what goes in, spend, shipping). Do the obvious engineering yourself.
- New ideas go in docs/agent/IDEAS.md. Don't build them unasked.

## Hard rules
- Commit as Joel Citron <jcitron@aimediagroup.com>. Never push to main/master/prod. Never force-push. Work lands in integration/approved via PR.
- Stage files by name. No `git add -A`. No screenshots over 500 KB in git. Never commit node_modules.
- Every game change: CHANGELOG.md line + version bump + commit + STATUS.md update (docs/agent/routines/finish-a-change.md).
- Never change a test just to make it pass. A failing test outside your change: stop and report.
- Only permissive licences (CC0, CC-BY, MIT, BSD, Apache, zlib, OFL). Read each file's own licence line.
- Acidlemon game rules: no tints/recolours, no photo-real textures on low-poly, no A/T-pose, music pauses on blur, separate music/SFX sliders, touch fades with gamepad, levels unlocked on previews only.
- Rules come only from Joel's words. If this file contradicts what Joel says now, Joel wins; record the change in DECISIONS.md.
<!-- studio-kit:end -->

## What the game is
- Cyberhell is a static Three.js browser FPS. Classic Doom WADs can be converted into its JSON level packs, and it also includes a browser level/pack editor.
- Live: https://cyberhell.acidlemon.com/
- Preview: TODO (studio): record the current integration/approved preview URL.
- Status: parked as of 2026-11-26 unless production breaks.

## Running and testing
- Requires Node.js 20 or newer. Run `npm install`, then `npm run dev` for the game and local API at http://localhost:5305.
- Run `npm test` for the unit tests plus exit and editor round-trip checks. Use `npm run test:api` for API changes, `npm run check:levels` for level changes, `npm run test:gamepad` for gamepad changes, and `npm run qa:articulation` for enemy-rig changes.
- For hitch/quality work, run `node tests/hitch.js` and `node tests/hitch-probe.js`; judge engine work by `engBlock`, not headless frame time.
- TODO (studio): document the exact still-capture command. Articulation QA stills use the locked `#080a0f` background.

## How the code is built
- `index.html` is the whole static game; `js/` contains engine modules, `levelPacks/` converted level sets, `midi/` music, `tests/` QA harnesses, `tools/` the dev server and WAD-to-JSON pipeline, and `api/` the optional editor API. Vercel deploys it with no build step.
- `js/cyber-quality.js` owns the Low/Medium/High quality budgets. `js/cyber-perf.js` exposes `window.CyberPerf` and records frame and instrumented-section timing.
- Convert root-level WADs from the repo root with `python tools/convert_all_wads.py`, then `python tools/patch_exit_switches.py`.
- The editor uses `.editor-data/` through the filesystem backend when cloud services are absent; its cloud backend is Neon metadata plus Vercel Blob payloads.

## Game-specific hard rules
- The quality tier never changes on its own during play. URL override wins over the saved Options choice, which wins over device auto-selection.
- Quality tiers may reduce simulation and rendering budgets, but must not change combat accuracy, damage, attacker count, reaction, or burst timing.
- PR #7 (`perf/hitch-quality-tiers`) is the sole performance track and must not be merged until Joel changes that decision.
- Keep legacy Cyberhell parked unless production breaks.
- Articulation QA stills must render on the locked `#080a0f` background.

## Pointers
- Status: docs/agent/STATUS.md
- Decisions and rejections (don't re-propose): docs/agent/DECISIONS.md
- Traps and lessons: docs/agent/LESSONS.md
- Shared modules this game uses: acidlemon-games/studio-kit/SHARED-REGISTRY.md
- Existing implementation plans: [.claude-documentation/plans/](.claude-documentation/plans/)
- Existing implementation audits: [.claude-documentation/audits/](.claude-documentation/audits/)
