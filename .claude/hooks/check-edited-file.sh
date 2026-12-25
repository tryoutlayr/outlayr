#!/usr/bin/env bash
# Only the edited file: the whole repo takes minutes when several agents share the machine, and CI checks all of it.
# Exit 2 hands what is left to the agent; any other code never reaches it.
path=$(jq -r '.tool_input.file_path // empty')
case "$path" in "$CLAUDE_PROJECT_DIR"/*) ;; *) exit 0 ;; esac
cd "$CLAUDE_PROJECT_DIR" || exit 0
out=$(vp check --fix --no-error-on-unmatched-pattern "$path" 2>&1) && exit 0
# Output that never names the file means vp did not get to it: a missing binary or runtime, nothing the agent wrote.
grep -qF "${path#"$CLAUDE_PROJECT_DIR"/}" <<<"$out" || exit 1
printf 'Your edit is saved. vp check still reports:\n%s\n' "$(tail -40 <<<"$out")" >&2
exit 2
