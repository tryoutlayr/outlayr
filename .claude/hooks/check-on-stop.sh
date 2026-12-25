#!/usr/bin/env bash
# Agents also write files from Bash (heredocs, python), which the Write|Edit hook never sees. Read-only here: the
# agent runs the fix, so a turn that edited nothing never rewrites someone's files.
input=$(cat)
jq -e '.stop_hook_active' <<<"$input" >/dev/null && exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0
[ -n "$(git status --porcelain 2>/dev/null)" ] || exit 0
files=()
# Not mapfile: macOS still ships bash 3.2.
while IFS= read -r -d '' file; do files+=("$file"); done \
    < <(git diff --name-only -z --diff-filter=d HEAD; git ls-files -z --others --exclude-standard)
# These decide what every other file is checked against. No paths means the whole repo.
if printf '%s\n' "${files[@]}" | grep -qE '(^|/)(vite\.config\.ts|package\.json|pnpm-lock\.yaml)$|^packages/config/|\.css$'; then
    files=()
fi
out=$(vp check --no-error-on-unmatched-pattern "${files[@]}" 2>&1) && exit 0
printf 'vp check fails. Run `vp check --fix`, then fix what it still reports:\n%s\n' "$(tail -30 <<<"$out")" >&2
exit 2
