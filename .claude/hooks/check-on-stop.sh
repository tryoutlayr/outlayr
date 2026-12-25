#!/usr/bin/env bash
# Agents also write files from Bash (heredocs, python), which the Write|Edit hook never sees. Read-only here: the
# agent runs the fix, so a turn that edited nothing never rewrites someone's files.
input=$(cat)
jq -e '.stop_hook_active' <<<"$input" >/dev/null && exit 0
cd "$CLAUDE_PROJECT_DIR" || exit 0

changed=()
whole=
while IFS= read -r -d '' file; do
    case "$file" in
        # These change the verdict on files nobody touched.
        vite.config.ts | package.json | pnpm-lock.yaml | packages/config/*) whole=1 ;;
    esac
    case "$file" in
        *.js | *.jsx | *.mjs | *.cjs | *.ts | *.tsx | *.mts | *.cts | *.json | *.jsonc | *.css) [ -f "$file" ] && changed+=("$file") ;;
    esac
done < <(git diff --name-only --no-renames -z HEAD 2>/dev/null; git ls-files --others --exclude-standard -z)
[ -n "$whole" ] && changed=()
[ -n "$whole" ] || [ ${#changed[@]} -gt 0 ] || exit 0

out=$(vp check --no-error-on-unmatched-pattern "${changed[@]}" 2>&1) && exit 0
printf 'vp check fails. Run `vp check --fix` on the files it names, then fix what it still reports:\n%s\n' "$(tail -30 <<<"$out")" >&2
exit 2
