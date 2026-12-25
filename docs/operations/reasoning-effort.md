# Reasoning effort

What low, medium and high reasoning effort get us on Outlayr work, measured on 2026-12-25 with Opus 5.6 in Claude Code. [Agent evals](./agent-evals.md) has the suites and how to run them again.

**Low passed 57 of 61 runs, medium 56 and high 59.** That gap is small enough to be chance (p = 0.68 and 0.44). Against high, low cost 27% less and took 33% less model time; medium cost 19% less and took 24% less. No kind of task clearly needed high.

## What we ran before

Sessions on `talos` from 2026-11-28 to 2026-12-25:

| Agent | At high effort | The rest |
| --- | --- | --- |
| Claude Code | 45.7M output tokens, 60% | medium, most of it subagents |
| Codex | 11.2M output tokens, 99% | low and medium, under 0.1M |
| T3 Code | 8,322 of 8,741 runs | 265 not set, 110 max, 24 low, 20 medium |

Nobody used `xhigh`, and `max` only ran on DeepSeek and MiniMax. Of the 700 pull requests merged last, 321 came from a Claude branch with output at high effort.

## Results by kind of task

24 tasks taken from merged pull requests, graded by tests and checks the agent never sees. Each cell has the runs that passed, then the mean output tokens, model time and cost of a run at API prices.

| Task | Low | Medium | High | Use |
| --- | --- | --- | --- | --- |
| Fix with a clear spec (11 tasks) | 22/22, 8.7k, 70 s, $0.80 | 21/22, 9.7k, 79 s, $0.86 | 22/22, 12.2k, 98 s, $1.02 | low |
| Bug told as a symptom (5) | 14/15, 10.2k, 88 s, $0.88 | 14/15, 10.9k, 92 s, $0.97 | 15/15, 16.5k, 140 s, $1.29 | low or medium |
| Convex function (2) | 6/6, 8.6k, 74 s, $1.01 | 6/6, 10.9k, 96 s, $1.27 | 6/6, 12.3k, 106 s, $1.44 | low |
| Speed (1) | 3/3, 4.8k, 39 s, $0.36 | 3/3, 4.4k, 36 s, $0.37 | 3/3, 5.7k, 46 s, $0.49 | low |
| Dutch copy across the web app (1) | 3/3, 5.1k, 46 s, $0.78 | 3/3, 6.0k, 54 s, $0.86 | 3/3, 6.8k, 60 s, $0.99 | low |
| Broken type check (1) | 3/3, 1.7k, 16 s, $0.23 | 3/3, 1.9k, 18 s, $0.24 | 3/3, 2.6k, 23 s, $0.30 | low |
| Unused files (1) | 3/3, 6.9k, 57 s, $0.67 | 3/3, 7.1k, 59 s, $0.66 | 3/3, 8.9k, 72 s, $0.85 | low |
| Review for bugs (1) | 3/3, 5.5k, 54 s, $0.45 | 3/3, 6.2k, 59 s, $0.48 | 3/3, 10.4k, 97 s, $0.72 | not settled, see below |
| Writing tests (1) | 0/3, 5.9k, 48 s, $0.33 | 0/3, 7.9k, 65 s, $0.42 | 1/3, 10.8k, 89 s, $0.57 | medium, with the prompt below |
| **All** | **57/61, 7.9k, 67 s, $0.74** | **56/61, 8.9k, 75 s, $0.82** | **59/61, 11.9k, 99 s, $1.02** | |

If the work we ran at high on Claude behaves like these tasks, medium would have written about 11M fewer output tokens in those four weeks, and low about 15M.

## Reading the runs

- **Writing tests** (`date-format-tests`). Every miss was the same: the tests caught eight of nine ways to break the function, but not counting a repeated date once. `xhigh` passed 1 of 3 at $0.95 a run. `max` passed 3 of 3, at $3.40 and 11 minutes of model time a run.
    One more sentence in the prompt did the same for less: "Check your tests by breaking the function in many small ways, one at a time, and making sure one fails each time." With it medium passed 3 of 3 at $0.74, and low 1 of 3 at $0.60.
- **Review** (`find-parser-bug`). Every run did what the prompt asked: all the cut names it reported were real, 23 at low, 24 at medium and 21 at high. The one bug we went on to fix in #1256, names cut inside an accented word like "Conéctate", came up in two of three runs at low and medium and in all three at high.
- **Symptom bugs** (`payday-early`). Low and medium each failed once, by writing the next payday early and editing existing tests that said otherwise. A trial run at high made the same choice before the grader was final, so more effort doesn't rule it out.
- **Specced fixes.** Medium missed `undo-preview` once and passed it once. Low and high passed it both times.

In the bug, Convex and speed cases, the median source change was 22 lines at low, 17 at medium and 22 at high. That says nothing about how good the code is: nobody reviewed it.

## What to do with it

1. Start work that a test, a type check or a clear spec will judge at low or medium.
2. Leave reviews at high until more than one review task says otherwise. Nothing tells you what a review missed, and high was the only effort to find the #1256 bug every time.
3. For tests that guard a rewrite, use medium and ask for the breaking check above. That beats raising the effort.
4. When low or medium fails its check, run it again before raising it. Outside test writing, no task failed twice at the same effort.

## Limits

- Two runs per effort for the specced fixes and three for the rest. That finds big gaps, not small ones, and six of the nine kinds of task rest on a single task.
- Only Claude Opus 5.6 ran. Most of the history is Opus 5.5, and Codex and DeepSeek effort wasn't compared.
- Visual design, planning, long sessions and orchestrating other agents aren't covered. No grader here can judge them.
- Personal instructions, memory and MCP servers stay out of the sandbox.
- Specced fixes ran against that morning's instructions on `main`, the rest against `fc92467c2`.
- The extra sentence and the `xhigh` and `max` runs were tried on `date-format-tests` only. The committed prompt leaves the sentence out.
- One run at high failed a flaky shipped test and passed when graded again. It counts as a pass, and the grader now runs a failing suite twice.

## Found on the way

`parseNotification` in the native app still cuts store names on `main`: "Farmacia 24/7" becomes "Farmacia", "Arepas con Todo" becomes "Arepas", "Panadería El 5 de Julio" becomes "Panadería" and "Dr. Martens" becomes "Dr".
