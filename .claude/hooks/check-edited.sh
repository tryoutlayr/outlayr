#!/usr/bin/env bash
# vp check resolves lint paths from the working directory and rejects "..", so run it from the root on a relative path.
root=$(realpath "$CLAUDE_PROJECT_DIR") || exit 0
path=$(jq -r '.tool_input.file_path // empty')
[ -n "$path" ] && path=$(realpath "$path" 2>/dev/null) || exit 0
case "$path" in "$root"/*) ;; *) exit 0 ;; esac
case "$path" in
    *.js | *.jsx | *.mjs | *.cjs | *.ts | *.tsx | *.mts | *.cts | *.json | *.jsonc | *.css) ;;
    *) exit 0 ;;
esac
cd "$root" && vp check --fix --no-error-on-unmatched-pattern "${path#"$root"/}"
