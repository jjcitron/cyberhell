# Routine: finish a change
Done means every box below, with evidence.
1. Run the tests for this kind of change (AGENTS.md > Running and testing). Read the last line of each check, not just its exit code.
2. Visual change: before/after stills you looked at yourself. Perf change: numbers before/after, same method.
3. CHANGELOG.md: one plain sentence for players (game changes only).
4. Bump the version.
5. Stage files by name; commit as Joel Citron <jcitron@aimediagroup.com>.
6. Update docs/agent/STATUS.md (add the item, drop the oldest past 10, delete stale lines).
7. If Joel decided or rejected something: add it to DECISIONS.md in his words.
8. If this cost an extra round: add one line to LESSONS.md.
9. If a shared module changed: list propagate_to consumers (SHARED-REGISTRY.md).
10. Report in 5 lines: what changed in the game, preview link, what's waiting on Joel, what you couldn't check.
