#!/usr/bin/env sh
set -eu

# Replace or extend this file with project-specific checks (tests, lint, typecheck).

if command -v rg >/dev/null 2>&1; then
  rg_cmd=rg
elif command -v rg.exe >/dev/null 2>&1; then
  rg_cmd=rg.exe
else
  echo "verify failed: ripgrep (rg) not installed; gate cannot run its checks"
  exit 4
fi

if "$rg_cmd" -n "TODO_VERIFY_FAIL" . -g '!loop/guardrails/verify.*' >/dev/null 2>&1; then
  echo "verify failed: TODO_VERIFY_FAIL marker present"
  exit 4
else
  marker_status=$?
  if [ "$marker_status" -ne 1 ]; then
    echo "verify failed: ripgrep could not scan for failure markers (exit $marker_status)"
    exit 4
  fi
fi

for skill_name in i-have-adhd dialectic hegelian-dialectic multi-angle-swarm-analysis; do
  skill_file="loop/skills/$skill_name/SKILL.md"
  if [ ! -f "$skill_file" ]; then
    echo "verify failed: missing bundled skill $skill_file"
    exit 4
  fi
  if ! "$rg_cmd" -q "^name: $skill_name$" "$skill_file"; then
    echo "verify failed: $skill_file does not declare its directory name"
    exit 4
  fi
done
for license_path in loop/skills/i-have-adhd/LICENSE loop/skills/multi-angle-swarm-analysis/LICENSE; do
  if [ ! -f "$license_path" ]; then
    echo "verify failed: bundled skill is missing third-party notice $license_path"
    exit 4
  fi
done

echo "verify passed: bundled runtime integrity present; no project-specific checks configured"
exit 0
