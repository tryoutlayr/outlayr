# Review themes

Once a week, rank what CodeRabbit keeps raising and what the agent did about it:

```sh
vpx scripts/review-themes.ts            # the last 500 review comments, about a week
vpx scripts/review-themes.ts --limit 3000 --dump /tmp/rows.tsv
```

The first table counts findings per theme, split by the reply: `Fixed` when a reply names the fixing commit or CodeRabbit marked it addressed, `Declined` when a reply opens with declining, dismissing, keeping or leaving. The second table says why declined findings were declined. `--dump` writes one row per finding (id, theme, outcome, severity, CodeRabbit category, path, title) for a closer read.

Act on a theme that recurs inside the window:

- **Fixed 3 or more times:** the same bug keeps reaching review. Propose the lint rule, oracle test, fixture or typed API that would have caught it before review, in a PR that also clears the existing violations.
- **Declined 3 or more times for the same reason:** add a `path_instructions` entry to `.coderabbit.config.ts` scoped to the paths it hits, citing the repo rule the declines relied on. Only an owner decision or a repo rule justifies an entry; a rare case does not.

When `unthemed` grows past half the findings, read its rows in the dump and add a theme to `THEMES` in the script. Themes match the finding title or path, first match wins, so put narrow themes first.
