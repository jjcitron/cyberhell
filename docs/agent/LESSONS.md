# Traps and lessons (each one cost a round of fixes)
- [2026-10-12] Articulation QA stills drifted from `#080a0f` to `#1a1d22`. Lesson: render Cyberhell articulation stills on the locked `#080a0f` background.
- [2026-11-30] A frame-rate probe can sample a shader-compile stall and lower quality on hardware that does not need it. Lesson: never change the resolved quality tier automatically during play.
