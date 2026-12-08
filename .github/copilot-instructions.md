<!-- operating-manual:startup:begin -->
## Operating manual startup adapter
Read `loop/policy/STARTUP.md`, then `loop/policy/SHARED.md` from the repository root.
Read `loop/policy/ROUTING.md` when selecting workers or crossing providers.
Use the read-only preflight for claim-history summaries; never dump full host boards or ledgers into model context.
Those policies override only obsolete shared process, model, or budget defaults; local project safety and product laws remain in force.
Discover `AGENTS.md`, `CLAUDE.md`, `CODEX.md`, `GROK.md`, `GEMINI.md`, and `.github/copilot-instructions.md` when present, then follow `ROUTING.md`, `loop/coordination.md`, `loop/contract.md`, and the existing `loop/guardrails/verify.sh` or `verify.ps1` gate.
Check the nearest nested `AGENTS.md` before working in a subtree and use the existing claims/coordination references for shared files.
Native adapter: apply this startup contract in GitHub Copilot sessions.
<!-- operating-manual:startup:end -->

# GitHub Copilot adapter

All paths below are relative to the repository root, not this .github directory.

Identify the repository root and read AGENTS.md, CLAUDE.md, CODEX.md, GROK.md, GEMINI.md and .github/copilot-instructions.md when present. These are complementary; applicable nested instructions govern their subtree. Claude remains the primary in-repo developer/orchestrator by default. Preserve current user intent and selected harness. Follow loop/coordination.md, check claims and preserve existing work.

Read loop/policy/STARTUP.md and loop/policy/SHARED.md. They are the current shared process, coordination, verification and budget policy. For delegation or provider work, read loop/policy/ROUTING.md. Detailed manuals are task-specific references, not compulsory startup reading. Current project-specific safety laws and actual verification requirements remain binding.

Respect Copilot's native instruction loading and available tools. Never assume another CLI's permissions, background delivery or model routing applies to this session. Report unsupported capabilities without inventing a replacement. Keep changes task-scoped and run the repository's actual applicable checks.
