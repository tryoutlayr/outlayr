# Bank emails

A Pro user gets `CODE@inbox.tryoutlayr.com`, and their own Gmail or Outlook forwards bank emails to it. The Worker in `apps/inbox` signs each email and posts it to the backend at `/bank-email`. Nothing works until every step below is done, and nobody sees the feature until the last one.

## Opening it

1. Create a Cloudflare API token with **Email Routing Rules: Edit** on `tryoutlayr.com` and nothing else. It can edit the rule behind `support@` too, so keep it only in the Worker.
2. Check that `ZONE_ID` in `apps/inbox/wrangler.jsonc` is the zone of `tryoutlayr.com`.
3. Deploy the backend, then the Worker with `vp run --filter @outlayr/inbox deploy`. The other way round, mail would wait at the sender.
4. Set the Worker's secrets with `wrangler secret put`: `EMAIL_RULES_TOKEN`, and a new random `BANK_EMAIL_SECRET` of 32 characters or more.
5. Set on the backend: the same `BANK_EMAIL_SECRET`, `BANK_EMAIL_DOMAIN` (the Worker's `INBOX_DOMAIN`) and `BANK_EMAIL_WORKER_URL` (its `workers.dev` address).
6. Publish the [policy change](policy-change.md).
7. Add an insight alert on error lines containing `[bank email]`, set up like the others in [backend logs](backend-logs.md#alerts).
8. Set `BANK_EMAIL_ACCOUNTS` to a few emails, then to `all`. Emptying it stops the feature for everyone and discards mail that still arrives.

## Traps

- **Never rename the Worker.** Every address's rule points to its name, so a rename breaks them all.
- **200 addresses at most.** Cloudflare allows 200 rules on the whole domain, `support@` included, and a paused or lapsed user keeps theirs. The backend logs an error from 150. Ask Cloudflare for more then. If they refuse, move `inbox.` to another provider with the same addresses: only `lib/inbox.ts` and the Worker know about Cloudflare.
- **The Worker keeps no logs**, because an invocation log names the sender and the recipient. Its reasons reach the backend's logs without an address in them.
- **Raw emails never go in an issue, a test or a log.** The repository is public. Invent fixtures.
