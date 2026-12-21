# Importer triage

## Finding failing imports

When an app backup cannot be read, the app and the web app send `import_failed` with the source app, the reader's error kind as `reason` (`notExport`, `notBackup`, `damaged`, `realbyte`, `newer`) and the stage that refused it as `rejection_detail` (`missing_required_headers`, `not_pdf`, `no_rows`, `too_large` and so on; each reader's error type lists its own). It also carries `file_extension` (a known extension, `other` or `none`), and `mime_type` and `file_size_bytes` when the platform reports them; the app's share sheet hand-over does not. Never the file's name or contents. Like every usage event, it is only sent with **Share analytics** on. Rank the last week in PostHog SQL:

```sql
SELECT properties.source AS source, properties.rejection_detail AS detail, properties.file_extension AS extension, count() AS failures
FROM events
WHERE event = 'import_failed' AND timestamp > now() - INTERVAL 7 DAY
GROUP BY source, detail, extension
ORDER BY failures DESC
```

Compare with `import_finished` for the same source to see the share of attempts that fail. A file that reads but imports wrong sends no event; those come from support.

## Turning a file into a fixture

With the failing export on disk, from the repo root:

```sh
vpx packages/importer/scripts/triage.ts <export> --name <slug>
```

It reads Rial CSV and Tu Caja XLSX; the source comes from the file, or `--source rial|tu-caja`. It writes `packages/importer/src/sources/fixtures/<source>-<slug>.<ext>` and a `.parse.txt` with one line per account, category, entry and transfer as the parser reads them today. Account names become `Cuenta N` (keeping a currency word the reader uses), note words become `notaN` unless a category or type uses them, numbers in notes are scrambled, and every amount is scaled by one random factor, so equal amounts stay equal and Bs = USD × rate still holds. Categories, types, days and rates are kept, since parsers key on them. Formulas, sheet names and document properties are dropped. Read the printed lines before committing.

It writes nothing when:

- the first row names no account and amount column, so it cannot tell what to replace,
- a workbook has a second sheet, comments, links or any part it does not rewrite,
- a replaced word still appears in the fixture,
- the fixture reads differently from the original in its days, kinds, currencies, notes, currency guesses, accounts or categories, so it may not reproduce the bug. `--force` writes it anyway.

Fix the parser, then:

```sh
vpx packages/importer/scripts/triage.ts packages/importer/src/sources/fixtures/<file>
```

prints the recorded reading against this checkout's as a diff. Paste it in the fix PR, then add `--accept` to record the new reading. `fixtures.test.ts` holds every fixture to its `.parse.txt`.

Money Manager, Bluecoins and Money Pro files have no anonymizer yet. Add one to `scripts/anonymize.ts` with the first bug in that format: a database holds tables the parser never reads.
