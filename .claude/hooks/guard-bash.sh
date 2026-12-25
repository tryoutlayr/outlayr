#!/usr/bin/env bash
command=$(jq -r '.tool_input.command // empty')

block() {
    echo "$1" >&2
    exit 2
}

# Quoted text and heredoc bodies are prompts and file contents, not commands. What a shell would still run is added
# after the rest: `$(...)` and backticks where they expand, and what `bash -c`, `eval`, `ssh` or a shell's heredoc gets.
# A quoted single word, like "--no-verify", counts as if it had no quotes.
code=$(LC_ALL=C awk '
    BEGIN { shell = "(^|[^A-Za-z0-9_.-])(bash|sh|zsh|dash)"; ssh = "(^|[^A-Za-z0-9_.-])ssh[ \t]" }
    { line[NR] = $0 }
    function expands(text) { return text ~ /\$\(|`/ }
    # Puts code outside quotes, and at the end of each command keeps the strings that a shell in it would run.
    function put(text) {
        out = out text
        if (text ~ /[ \t;&|]/) { if (word) strings = strings ";"; word = 0 }
        else if (word) strings = strings text
        if (text !~ /[;&|]/) { part = part text; return }
        if (part ~ (shell "([ \t]+-[A-Za-z0-9-]+)*[ \t]+-[A-Za-z]*c([ \t]|$)") || part ~ /(^|[^A-Za-z0-9_-])eval[ \t]/ || part ~ ssh)
            run = run strings ";"
        part = strings = ""
    }
    function flush(plain) {
        plain = held != "" && held !~ /[ \t;&|()`]/ ? held : "_"
        out = out plain
        part = part plain
        strings = strings held
        word = 1
        if (quote == "\"" && expands(held)) run = run held ";"
        held = ""
    }
    # Returns 1 when the line ends in a backslash, so the next one continues it.
    function scan(text, i, c) {
        for (i = 1; i <= length(text); i++) {
            c = substr(text, i, 1)
            # A heredoc starts outside quotes, or in a "$(...)". Not in <<<, and not where prose mentions one.
            if (c == "<" && substr(text, i, 2) == "<<" && (quote == "" || (quote == "\"" && expands(held)))) {
                if (substr(text, i, 3) == "<<<") { i += 2; continue }
                if (doc == "") { doc = substr(text, i); reader = part held }
            }
            if (quote == "") {
                if (c == "\\") { if (i == length(text)) return 1; put("_"); i++ }
                else if (c == "\"" || c == "\047") quote = c
                else put(c)
            }
            else if (c == quote) { flush(); quote = "" }
            else if (c == "\\" && quote == "\"") { held = held "_"; i++ }
            else held = held c
        }
        return 0
    }
    END {
        for (n = 1; n <= NR; n++) {
            doc = ""
            joined = scan(line[n])
            if (quote != "") held = held ";"
            else put(joined ? " " : ";")
            if (!match(doc, /^<<-?[ \t]*["\047\\]?[A-Za-z_][A-Za-z0-9_]*/)) continue
            end = substr(doc, 1, RLENGTH)
            literal = end ~ /<<-?[ \t]*["\047\\]/
            sub(/^.*<<-?[ \t]*["\047\\]?/, "", end)
            fed = reader ~ (shell "([^A-Za-z0-9_.-]|$)") || reader ~ ssh || doc ~ /[|][ \t]*([A-Za-z0-9_.\/-]*\/)?(bash|sh|zsh|dash|ssh)([^A-Za-z0-9_.-]|$)/
            for (last = n + 1; last <= NR; last++) {
                text = line[last]
                gsub(/^[ \t]+|[ \t]+$/, "", text)
                if (text == end) break
            }
            if (last > NR) continue
            for (n++; n < last; n++) if (fed || (!literal && expands(line[n]))) run = run line[n] ";"
        }
        print out ";" run held
    }
' <<<"$command")

if grep -qE '(^|[;&|(`][[:space:]]*)(npx[[:space:]]+)?pnpm([[:space:];)`]|$)' <<<"$code"; then
    block "Use vp, not pnpm: vp install, vp run <task>, vp exec, vp check."
fi
if grep -qE 'git[[:space:]]+(commit|merge|rebase)[^;&|]*--no-verify' <<<"$code"; then
    block "Hooks stay on: drop --no-verify and fix what the hook reports. A checkpoint commit can use the wip type: wip(app): half the form."
fi
# .env.schema and .env.example are committed and hold no values.
files=$(sed -E 's/(process|import\.meta)\.env\.[A-Z][A-Z0-9_]*/_/g; s/\.env\.(schema|example)([^[:alnum:]._-]|$)/_\2/g' <<<"$command")
if grep -qE '(cat|less|more|head|tail|bat|sed|awk)[[:space:]][^|;&]*\.env(\.[A-Za-z]+)*[.*]*["'\'']?([[:space:]]|$|[;&|)])' <<<"$files"; then
    block "Never print an env file. The names, types and docs of every app variable are in apps/<app>/src/env.ts."
fi
exit 0
