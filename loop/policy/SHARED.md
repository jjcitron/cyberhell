# Shared operating policy — 1.0.0

## Scope and authority

The selected session model owns the task, decisions, integration and final answer. Claude remains Joel's primary in-repo developer/orchestrator by default; Codex owns portfolio PM context. Neither role overrides the user's selected harness or task. No second orchestrator or automatic scheduler is created. For scheduled or unattended work, the existing per-skill trust ledger remains binding; no skill may exceed its earned tier.

Inspection, explanation, status, review and diagnosis do not authorize fixes or external mutations. Implementation stays within the requested outcome. Never infer permission for production deployment, advertising spend, new credentials, billing settings, migrations, dependencies, messaging or unrelated changes. Existing approval boundaries remain. Never touch auth, billing, migrations, secrets or production configuration unattended. Do not exceed 200 changed lines in a commit without approval; this is not a limit on reading or an excuse to split unsafe changes. Never invent an endpoint, secret, dependency or path convention.

## Ownership and state

Preserve changes you did not make. Identify repository root and nested rules; check global claims and the local lane board before edits. Isolate overlapping work in separate worktrees or coordinate ownership; a second worktree is not permission to change a claimed shared file. Claim narrow paths, then release them and close the job when finished. Preserve shared board history and never record credentials.

Retain existing project ledgers and state; never copy live ledger data between repositories. Update only relevant current facts, with source and timestamp, and label unverified carry-forwards. Do not replace another project's active work in host state. Read-check-write against the previously observed version: use the installed state.mjs compare-and-swap helper for JSON state, or an equivalent checked patch for text; on conflict reread and reconcile, never blindly overwrite. Keep the same state schema and all existing safeguards. Detailed history belongs in run artifacts, not startup memory.

## Work and verification

Use the smallest workflow that can prove the requested outcome. Small, tightly coupled changes may stay with the root. Consequential or independently parallel work needs a bounded plan/handoff and independent verification. Define acceptance evidence before implementation; no generic full-plan ritual for trivial tasks. Relevant repository tests and applicable gates still apply.

Every worker gets scope, owned files or read-only boundaries, acceptance criteria, exact checks and a deadline. Default deadlines: 10 minutes discovery, 15 minutes implementation, 20 minutes broad independent work. Collect partial artifacts at deadline, stop a stalled worker through its actual host mechanism, and reclaim the work. No open-ended waits, empty-result all-clears, forced worker counts or overlapping write lanes.

The maker is not its own independent checker. Use fresh context for consequential review; give the checker requirements and raw evidence, not the maker's rationale. Verify every delegated finding that supports acceptance. Count expected and received results and disclose missing coverage. If maker/checker disagree twice, stop the disputed action and ask Joel.

Do not weaken, delete or change tests merely to pass. Preserve a meaningful regression case for fixed production failures. A successful harness gate proves its stated checks only; shipping needs product-specific evidence. A local commit, closed ticket, HTTP 200 or model agreement does not prove a production workflow. Write the existing goal/predicate artifact before claiming a standing goal achieved; do not create a platform Goal unless requested.

On this host, use `agent-cli` (the manual's `bin/agent-cli`, on PATH) first: `agent-cli doctor` at session start, and its subcommands in preference to re-reading files or guessing commands for git state, Databricks CLI runs, node_modules health, worktree removal, env variable names, Agent Room, boards, the gate, schema drift and nightly-audit PRs. `agent-cli <cmd> --help` documents each.

Readiness checks distinguish READY, FAILED, PENDING and UNKNOWN; only PENDING merits waiting. Retry only with new evidence or a changed approach. Finish with changed files, checks and exact evidence, remaining limits, and one next action.

## Reuse gate, open loops and decisions

Added 2026-11-23 (Joel; orchestrator-skill fold-in, job open-loops-foldin). Before building a new service, MCP tool, shared UI component, auth/tracking module, proxy or canonical Databricks table/view, check `registry/SHARED-REGISTRY.md` in this manual. If the capability exists, reuse or extend the canonical module and name every consuming repo that needs the change; never silently fork it. When you create or materially change a shared capability, update its registry row in the same job. Every question that needs Joel's call and outlives the session goes into the Open Loops queue (`agent-cli loops add`), never only into terminal scrollback; at session end, check `agent-cli loops list --mine` for answered loops you own and apply or close them. Settled product and architecture calls are logged in `C:\Dev\agentnotes\DECISIONS.md` (`agent-cli loops answer <id> "<decision>" --log`); read it before re-asking.

## Shipping gate: real-path QA before production

Added 2026-11-12 after the Berkeley College lead form failed silently for two weeks. A port declared "verified live" had only been checked page-loads-OK, and every multipart submit was rejected before reaching the client.

Nothing reaches production without a QA pass by a checker other than the maker (a fresh-context QA agent at minimum), recorded with its evidence. Production means a merge or push to a branch that deploys, a DNS or traffic cutover, a decommission of the old system, or a new scheduled job. QA exercises the real user path end to end on the deployed target, not a proxy. For any form, lead, call or conversion handler, that means a submit from the actual page in a real browser and confirmation of the downstream receipt: the client endpoint's reply, the thank-you redirect, and the tracking event. Page loads, an HTTP 200, a hand-built request, or unit tests with the client stubbed are not a pass. Where a real submit would create a live client lead, prove the fields were parsed with a validation probe (for example a deliberately invalid phone that returns the field-level error, not the missing-fields error). Then make one real test submit the account team expects and confirm it on the client's side. A port or migration is checked against the old system's behaviour on real traffic shapes (content types, encodings, headers, methods), not against the new code's assumptions. Keep the old system restorable until that check passes. Every production handler logs each outcome, success and every failure branch, without PII, so a silent failure is countable. If the QA pass cannot be completed, the work is not done: say so and do not cut over.

## Joel's assistant-overage policy

Target combined assistant/harness overages below $500 per calendar month beyond existing subscriptions. Included usage and overage are different; application inference, cloud and client advertising budgets are separate. Unknown usage or costs remain UNKNOWN, never zero. Do not infer actual subscription charges from API list prices or claim a spending cap is enforced by this file.

Plan ordinary discretionary overages within $400, reserving $100 for recovery/finishing; this allocation is a recommendation. At $500 defer discretionary overage. Joel permits emergency or worthwhile-completion exceptions with a bounded incremental estimate, expected benefit and stop condition. Ask when a material exception cannot be bounded. Provider rate-limit signals constrain that provider; use an already authorized suitable alternative or preserve progress, not uncontrolled retries. Quiet unattended ticks do not enter overage. Keep private billing out of shared company memory.

## Durable handoff

Close with usable evidence, not idle-agent status. Update relevant state, release claims and record completion. Preserve unresolved release holds until current evidence clears them through the owning lane. No commit, push, deployment, startup service or recurring monitoring is implied by installation or by the word done.
