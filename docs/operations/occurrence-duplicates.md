# Duplicate recurring charges

Two devices can generate different IDs for one charge when their landing times fall on different UTC days. This one-off pass checks the IDs against the parent and leaves ambiguous charges alone.

Use a scratch directory whose `package.json` lists `convex` so the CLI cannot pick up the backend's `.env.local`. Get the admin key from Daniel as a file. Each review call covers one page of ledgers and returns the `cursor` for the next, so the loop runs until it is `null` and stops on the first failed call. To check one ledger, run `occurrenceDuplicates:run '{"userId": "<userId>"}'` instead.

## Review first

```sh
set -eo pipefail
export CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat <key file>)"
convex() { <repo>/packages/backend/node_modules/.bin/convex "$@"; }
cursor=null
: > dry-run.jsonl
while :; do
  out=$(convex run occurrenceDuplicates:run "{\"cursor\": $cursor}")
  echo "$out" | jq -c '.reports[]' >> dry-run.jsonl
  cursor=$(echo "$out" | jq '.cursor')
  [ "$cursor" = null ] && break
done
```

Check each winner and the dates, amounts and currencies marked `tombstone`, with the generated `fee` that goes with each. The review writes nothing. Entries marked `kept` failed a safety check. The `skipped` list gives the reason for each ambiguous set. Delete any line or loser you do not want applied.

## Apply

Daniel must read the dry run and approve the apply run. Apply only takes the reviewed `dry-run.jsonl`, never a fresh plan.

```sh
jq -c '{userId, groups: [.groups[]
    | {winner, losers: [.losers[] | select(.outcome == "tombstone") | {localId, updatedAt, seq, date, fee: (.fee // null)}]}
    | select(.losers | length > 0)]}
  | . as $user | range(0; .groups | length; 50) as $i
  | {userId: $user.userId, dryRun: false, groups: $user.groups[$i:$i + 50]}' dry-run.jsonl |
while read -r args; do convex run occurrenceDuplicates:apply "$args" | jq -c '.[]' >> applied.jsonl; done
```

Each loser is checked again before it is written. A row or generated fee that changed since the review, or that gained tags, splits, attachments or photos, comes back `kept`. Each `tombstoned` charge and its matching generated fee sync as soft deletions. Batches commit separately, so a rerun after a failure only reports the finished ones as `missing`.
