---
name: multi-angle-swarm-analysis
description: Analyze a consequential decision through 3-5 independent, deliberately conflicting expert perspectives, then attack false consensus and synthesize a conditional verdict without averaging away disagreement. Use for strategy, architecture, product, investment, policy, risk, or prioritization decisions where several interests conflict and a fast, bounded analysis is more appropriate than the heavy recursive dialectic skill. Do not use for empirical lookups, obvious choices, routine code review, or product implementation.
---

# Multi-Angle Swarm Analysis

Run a dependency-free decision swarm using native subagents or headless peer-harness calls. Preserve independence as a reasoning control, not merely a speed optimization.

Adapted from `andysingal/llm-course/swarms.md`; see `LICENSE` in this directory for the retained upstream MIT notice.

## Boundary

- Produce decision analysis, not product-code changes.
- Use `dialectic` instead when the user needs deep belief calibration, multi-round structural synthesis, or a palette of non-ranked candidates.
- Use the repository's normal routing workflow for implementation. This skill may inform a plan, but it cannot replace maker/checker separation or the deterministic gate.
- Set a 10-minute research deadline and 20-minute fan-out wall unless stricter repository rules apply.

## Workflow

1. State the decision in one sentence, including constraints and what would change it. Ask one narrow question only if a missing fact would materially change role selection.
2. Generate 3-5 roles dynamically. Each role has:
   - `name`
   - `focus`: what it examines
   - `bias`: the interest or outcome it deliberately overrates
   Roles must conflict in interests or assumptions; complementary functional specialists are not enough.
3. Launch experts in parallel and isolated contexts. Give every expert the same decision and only its assigned role. Require:
   - verdict: `for`, `against`, or `conditional`
   - 2-3 role-specific arguments
   - one risk that other roles are likely to miss
   - no balancing, hedging, or anticipation of peer views
4. Optionally run one rebuttal round when the initial opinions expose a concrete disagreement whose resolution matters. Only then may experts see peer outputs.
5. Run a separate devil's advocate after the expert pass. It must identify:
   - the most dangerous shared assumption
   - a scenario where apparent consensus fails badly
   - one question the group avoided
   If the experts genuinely disagree, name the sharpest unresolved conflict instead of inventing consensus.
6. Synthesize at low creative variance. Do not vote or average. Report:
   - agreement that survived distinct biases
   - explicit conflicts and the cost of each side
   - material blind spots, including minority-only risks
   - a final `for`, `against`, or `conditional` verdict
   - conditions or evidence that would change the verdict
7. Save substantial runs to `swarm_analysis.md` or a user-approved path with roles, raw opinions, devil's-advocate output, and synthesis. Present a concise decision brief in chat.

## Failure checks

- Reject and regenerate roles if they differ only by job title or all optimize the same outcome.
- Reject an expert output that is balanced; it failed to supply an independent biased view.
- Do not treat unanimity as confidence until the devil's advocate tests shared assumptions.
- Preserve unresolved disagreement as information; never smooth it into generic compromise.
- If a worker times out, collect available output, stop it, and finish with the remaining perspectives while naming the missing angle.
- Never claim coding work is done from this analysis. A selected option must enter the normal plan, maker, checker, and gate path.

## Handoff

Return the decision, role set, per-role verdicts, consensus attack, unresolved conflicts, conditional verdict, change conditions, artifact path, and any timed-out or missing perspective.

## Done when

- 3-5 genuinely conflicting roles were generated dynamically.
- Expert contexts were independent until any explicit rebuttal round.
- A distinct devil's advocate ran before synthesis.
- The synthesis names agreement, unsmoothed conflict, blind spots, verdict, and change conditions.
- No implementation or gate claim was made.
