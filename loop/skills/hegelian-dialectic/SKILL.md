---
name: hegelian-dialectic
description: Run the separately installed upstream Electric Monk dialectic engine behind repository safety and verification boundaries. Use when the user explicitly asks for Hegelian dialectic, Electric Monks, deep multi-round contradiction analysis, or recursive adversarial synthesis. Do not use for routine review, empirical lookup, or implementation.
---

# Hegelian Dialectic Wrapper

Delegate the reasoning workflow to the exact upstream checkout without copying its ambiguously licensed prose into this portable skill.

## Load the engine

1. Use a path explicitly supplied by the user when present.
2. Otherwise, check the task-specific environment variable `HEGELIAN_DIALECTIC_SKILL_PATH`.
3. Otherwise, resolve the repository root containing this wrapper and check the sibling path `../external-skills/hegelian-dialectic-skill/SKILL.md`.
4. If none resolves to a file, stop and report that the upstream source must be installed from `https://github.com/KyleAMathews/hegelian-dialectic-skill`; do not invent or reconstruct its instructions.
5. Read the resolved upstream `SKILL.md` completely, then follow it subject to the boundaries below.

## Boundaries

- This wrapper's manifest name is `hegelian-dialectic`; do not expose the upstream file's internal `name: dialectic` as a second discovered skill.
- Produce analysis artifacts only. Do not implement a selected option or claim a repository gate passed.
- Platform, user, safety, repository, routing, maker/checker, and deterministic-gate requirements override the upstream workflow.
- Require user authorization before writing analysis artifacts when the request is otherwise read-only.
- Give every spawned worker a wall-clock deadline and report missing perspectives.
- Send any selected action through the repository's normal implementation and verification workflow.

## Handoff

Return the upstream engine's requested analysis outputs plus the checkout path used, any missing perspective, and a clear statement that no implementation or gate claim was made.
