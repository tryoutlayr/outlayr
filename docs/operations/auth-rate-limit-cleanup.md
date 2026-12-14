# Old email rate limits

Before the backend started using HMACs, it keyed the `passwordPerAddress` and `emailAuth` buckets by the SHA-256 of the lowercased address. Anyone with an address can check its hash against those rows. They never expire on their own. Buckets written since the deploy are HMACs and expire an hour after their last write.

## Clear the old buckets

Run this once after the backend deploy. Get the production admin key from Daniel as a file and run the following in Bash on his own machine, from a scratch directory with no `.env` or `.env.local` whose `package.json` lists `convex`, because `packages/backend` picks up the local `.env.local`. The `unset` line matters: an inherited deploy key would win over the self-hosted URL and point the commands at another deployment. Keep the keys out of chats and tickets.

```bash
(
  set +x -euo pipefail
  unset CONVEX_DEPLOYMENT CONVEX_DEPLOY_KEY CONVEX_DEPLOYMENT_TOKEN CONVEX_URL
  convex="<repo>/packages/backend/node_modules/.bin/convex"
  export CONVEX_SELF_HOSTED_URL=https://api.tryoutlayr.com
  CONVEX_SELF_HOSTED_ADMIN_KEY="$(cat "<key file>")"
  export CONVEX_SELF_HOSTED_ADMIN_KEY
  trap 'rm -f rows.jsonl' EXIT

  "$convex" data rateLimits --component rateLimiter --limit 31999 --order asc --format jsonLines > rows.jsonl
  echo "rows read: $(wc -l < rows.jsonl)"
  jq -sc '
    map(select((.name == "passwordPerAddress" or .name == "emailAuth")
               and ((.key // "") | test("^[0-9a-f]{64}$")))) |
    group_by(.name)[] |
    .[0].name as $name | map(.key) |
    range(0; length; 100) as $i |
    {name: $name, keys: .[$i:$i+100]}
  ' rows.jsonl |
    while IFS= read -r batch; do
      "$convex" run guests:forgetUnkeyedAddressBuckets "$batch" </dev/null
    done
)
```

Each batch prints how many buckets it removed. Run it again until no batch runs. A repeat batch returns zero, and the mutation skips anything that isn't an old SHA-256 key, so a stray HMAC key is never touched.

The CLI asks for one extra row, so 31,999 is the largest page it reads, oldest first. If `rows read` says 31999, rows past the page are hidden. Then take the rows from a snapshot export instead: `"$convex" export --path snapshot.zip`, then `unzip -p snapshot.zip _components/rateLimiter/rateLimits/documents.jsonl > rows.jsonl` in place of the `convex data` line, and delete `snapshot.zip` right after, because it holds the whole database. `_components/mcp/_components/rateLimiter` is a different limiter; leave it alone.
