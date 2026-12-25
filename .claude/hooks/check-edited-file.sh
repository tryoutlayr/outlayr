#!/usr/bin/env bash
# Only the edited file: the whole repo takes minutes when several agents share the machine, and CI checks all of it.
path=$(jq -r '.tool_input.file_path // empty')
case "$path" in "$CLAUDE_PROJECT_DIR"/*) ;; *) exit 0 ;; esac
cd "$CLAUDE_PROJECT_DIR" || exit 0
vp check --fix --no-error-on-unmatched-pattern "$path"
