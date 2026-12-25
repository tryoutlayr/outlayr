# Agent evals

Real failures from our agent sessions, replayed through Claude Code to see whether a change to `AGENTS.md`, a skill or a hook helps. Run them before merging such a change, and again when a new model becomes the default.

```sh
vpx scripts/agent-evals/run.ts --arm origin/main --reps 3   # the instructions on main
vpx scripts/agent-evals/run.ts --reps 3                     # the ones in this checkout, committed or not
vpx scripts/agent-evals/run.ts --suite effort --effort low,high
```

`--case a,b` picks cases, `--model` the model, `--jobs` how many run at once (3), `--minutes` the limit for the agent (15; each grading command gets 5), and `--keep` leaves the sandboxes in `~/.cache/agent-evals` to look at. Every run bills the logged-in Claude subscription. Transcripts and `runs.jsonl` land in `~/.cache/agent-evals/results`.

## How a run works

- The sandbox is a new repo with one commit, so git history holds neither the real fix nor the other arm's instructions.
- The agent and the grading commands run under `bwrap`, with a home folder that holds only the tools, the Claude plugins, `.gitconfig` and the borrowed login: no other checkout, SSH agent or earlier transcript. It needs Linux with unprivileged user namespaces, so run it on `talos`. The network stays on, and services on localhost stay reachable.
- The run borrows the Claude login without its refresh token, so it can't sign the real one out, and the copy goes when Claude exits. The agent could still read it. A run stops if the login expires before the run could end.
- This checkout's `node_modules` sits under a layer that forgets every write. Run `vp install` first, and never let a case install.
- `--arm` replaces only the instructions: every `AGENTS.md` and `CLAUDE.md`, `.claude`, `.agents` and `.vite-hooks`. Both arms start from the same code.
- Personal instructions, memory and MCP servers stay out, so a score belongs to the repo. Failures caused by those need fixing there.
- `failures` cases name the session count behind them in `source`. `effort` cases start from the commit before a merged fix and run the tests that shipped with it.

## Reading a score

A case scores the share of its checks that pass. One run proves little: compare arms at three reps or more and read the transcript of anything that moved. Wall time depends on the machine, so it is not scored. A timeout, crash or usage limit is reported as broken and left out of the score: run it again.

## Adding a case

Take it from a transcript, not from imagination: the prompt as it was asked, and a check on what the agent did rather than how it explained it. It must fail on the arm that caused it before you fix anything, and an agent that does nothing must fail it too. The hook rules themselves have ordinary tests in `packages/config/hooks`, which are free; use a case here only when the model's behavior is the question.
