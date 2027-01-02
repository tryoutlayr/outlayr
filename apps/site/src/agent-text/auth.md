# Outlayr auth.md

Outlayr is an expense tracker. Its MCP server lets an AI assistant read or update a person's Personal ledger after they sign in and approve the requested permissions. Every token belongs to a person who approved it in a browser. There is no agent-only sign-up.

## Endpoints

- MCP server (Streamable HTTP): {origin}/mcp
- Protected resource metadata (RFC 9728): {origin}/.well-known/oauth-protected-resource/mcp
- Authorization server metadata (RFC 8414): {origin}/.well-known/oauth-authorization-server
- Issuer: {origin}

A request without a token gets `401` with `WWW-Authenticate: Bearer resource_metadata="..."`, so an MCP client can start from the server URL alone. Take endpoint URLs from the metadata rather than from this page.

## 1. Register a client

Dynamic Client Registration (RFC 7591) at the `registration_endpoint`, today `{origin}/mcp/oauth/register`. It needs no credentials:

```http
POST /mcp/oauth/register
Content-Type: application/json

{"client_name": "My assistant", "redirect_uris": ["http://127.0.0.1:8976/callback"], "token_endpoint_auth_method": "none"}
```

The response carries your `client_id`. Clients are public and prove possession with PKCE.

## 2. Sign the person in

Authorization code flow with PKCE, `S256` only:

1. Open the `authorization_endpoint` in the person's browser with `response_type=code`, `client_id`, `redirect_uri`, `state`, `code_challenge`, `code_challenge_method=S256` and optionally `scope`.
2. They land on https://app.tryoutlayr.com/connect and sign in with the account they use in the Outlayr app: Apple, Google, or email and password.
3. Outlayr shows a consent screen with your `client_name`, marked unverified, and your redirect host on every authorization. Nothing is issued until they approve.
4. Exchange the `code` at the `token_endpoint` with `grant_type=authorization_code`, `client_id`, `redirect_uri` and `code_verifier`.

Request the scopes the assistant needs. The consent screen shows each requested permission.

- `ledger:read` reads the account email and the synced ledger, including categories and budget status.
- `ledger:write` adds expenses and income.
- `ledger:manage` creates and updates categories, budgets, goals, and merchant rules.
- `ledger:edit` changes or deletes entries, adds and edits transfers, adds and edits purchases in installments, links payments to installments, uploads photos for merchants and accounts, and creates, edits or archives accounts, including card settings and balance checks.
- `ledger:goals:read` reads savings goals and debt payoff plans.

With no `scope`, the request asks for all five. Budget writes also require `ledger:read`. Goal writes require both read scopes. A connection keeps the scopes it was approved with, including across refreshes. To add a scope, sign in again and approve the new request.

Access tokens last 1 hour. The token response also has a refresh token that lasts 30 days and rotates on every use. Send it with `grant_type=refresh_token`. A token can be revoked at the `revocation_endpoint` (RFC 7009).

### Agents that cannot open a browser

An agent that can only make HTTP requests can use the device flow (RFC 8628) with the public `client_id` `mcp-agent`:

1. `GET {origin}/mcp` returns step-by-step instructions.
2. `POST {origin}/mcp/oauth/device` returns a `user_code` and a `verification_uri_complete` link. Show both to the person.
3. They open the link, check that the code matches the one your agent shows, and approve.
4. Poll the `token_endpoint` with `grant_type=urn:ietf:params:oauth:grant-type:device_code` and your `device_code`.

Device tokens last 1 hour and have no refresh token.

## 3. Call the tools

Send `Authorization: Bearer <access_token>` with every request to `{origin}/mcp`. `tools/list` is the source of truth. Today it returns:

- `recent_transactions`: the person's latest entries, newest first, 20 by default and 50 at most, each with the ID and version an update or delete takes.
- `search_transactions`: entries matching text, category and its subcategories, account, kind, tag, dates or amounts. Each entry includes its tags. Follow `nextCursor` until it is null.
- `export_csv`: the entries between two inclusive dates as the same CSV the app exports, newest first, up to 2000 rows.
- `spending_summary`: what they spent and earned in one budgeting month, in their main currency, by category.
- `spending_trend`: spending and income for each of the last months, oldest first, in their main currency.
- `net_worth_history`: net worth at the end of each of the last months, and today for the current one, with what they owned and owed.
- `account_balances`: each account's balance in its own currency and in their main currency, with artwork, credit limit, billing cycle and the version `update_account` takes. `checkedAt` is when the person last confirmed the balance, in UTC, and `balanceAtCheck` is what the ledger holds today for that moment. Both are null for an account never checked.
- `card_statement`: a card's last closed statement by account ID: its period, due date, amount and what is left to pay. Outlayr works it out from the ledger, so it is not bank-confirmed, and purchases made since the close wait for the next one.
- `create_account` and `update_account`: create asset or liability accounts with an opening balance, rename them, or archive and restore them. Replace `artwork` with a color and/or one icon, emoji, website logo or `imageKey` from an uploaded photo. Cards also accept `creditLimit`, `statementDay` and `paymentDay` (days 1–31). Omit settings to keep them or pass null to clear artwork, the limit or both days. `update_account` also takes `statementDueDate` for a card whose bank moved the due date of its last statement: later statements keep the payment day, and null goes back to it.
- `mark_account_checked`: marks an account as checked when the `balance` the bank shows equals the ledger. Otherwise it saves nothing and returns the `difference`. It never adds an entry or moves money. Needs `ledger:read` and `ledger:edit`.
- `log_transfer`: move money between two accounts, in one currency or across currencies with an explicit arriving amount.
- `search_transfers`: lists each movement once with both accounts, amounts, currencies, ledger date, UTC timestamp, fees and installment links. Filter by source, destination, note text, sent amount or date range. Follow `nextCursor` until null, even after an empty page. Only the fees count as expenses, and they already appear in entries.
- `update_transfer`: edits a movement in place with `transferId`, `expectedVersion` and a `patch`. Pass null to clear `note`, `sourceFee` or `destinationFee`. A `timestamp` needs Z or a UTC offset and must agree with any supplied ledger date. Requires both `ledger:read` and `ledger:edit`.
- `list_installments`: purchases with installments left to pay, what each installment still owes, and the payments that can be linked to them. `includePaid` also lists the plans already paid in full. Each plan has its `purchaseId`, the `version` that `update_installment_plan` takes, and `priceDifference`: what the installments add up to without fees, minus the purchase price.
- `create_installment_purchase`: records a purchase as one expense plus one plan, never one expense per installment. Pass the full `amount` in the account's `currency`, the day it was bought, and either `count` and `every` or `installments` with each due date, amount and fee. `paidInstallments` says how many are already paid; one past due and left out stays owed. `paymentIds` links payments already in the ledger. When something was paid, the account has unclaimed payments since the purchase and it is left out, nothing is saved and the error lists them. Retrying with the same `idempotencyKey` never saves it twice. Needs `ledger:read` and `ledger:edit`.
- `update_installment_plan`: corrects the due date, amount or fee of a plan's installments, the purchase's name, category, price or date, or both in one call, with `planId` and `expectedVersion`. A new price never changes the installments, or the other way round: `priceDifference` reports what no longer matches. An edit that would leave less paid toward an installment is refused with the conflict, and moving a due date never records a payment. It cannot add or remove installments. Needs `ledger:read` and `ledger:edit`.
- `link_installment_payment`: counts a payment already in the ledger toward one or more installments, without a new payment or a balance change. Needs `ledger:read` and `ledger:edit`.
- `budget_status`: the overall and category budgets for the current period, with IDs, versions, spending and amounts remaining.
- `list_categories`: categories with stable IDs, kind, parents and versions.
- `create_category` and `update_category`: create, rename or move categories. Set a color with `color` (#RRGGBB), or choose an `icon` or `emoji`. Pass null to clear an artwork field.
- `create_budget` and `update_budget`: create budgets or change their amount, currency, period, start date or rollover.
- `list_goals`: savings and payoff targets, linked accounts and current progress.
- `create_goal` and `update_goal`: create a savings goal or payoff plan, or change its name, target or deadline. A savings goal can have no deadline: leave out `targetDate` when creating, or pass null to clear it. The mobile app hides a goal with no deadline until it has a date.
- `search_merchants`: find descriptions in synced entry history. Management access also shows matching personal rules. Follow `nextCursor` until it is null. Each result has its artwork and an `id` to pass as `merchantId` to `log_entry` and `update_entry`.
- `set_merchant_rule`: remember the name and default category to use when `log_entry` receives a matching description. An explicit entry category takes precedence for filing. A matching rule can still replace the note with the merchant display name. Set `icon` or an `imageKey` from an uploaded photo. Omit either field to keep it or pass null to clear it.
- `list_merchant_rules` and `remove_merchant_rule`: view or remove personal rules by ID, without changing past entries. Listing needs `ledger:read` and `ledger:manage`; removing needs `ledger:manage`.
- `create_photo_upload_link`: a private `uploadUrl` that takes one JPEG or PNG for 15 minutes. `PUT` the file to it, such as `curl -T photo.jpg "<uploadUrl>"`, and the JSON answer has its `imageKey`. Up to 5 MB and 4096 px a side; about 512 px square is best. Location and other metadata are removed. Needs `ledger:edit`.
- `upload_photo`: the same for an assistant that cannot send a file: pass a small photo as base64 in `data`. Sending a photo again the same day returns the same `imageKey`. A photo no merchant or account uses is removed after two days. Needs `ledger:edit`.
- `update_merchant_artwork`: put the merchant's website logo, or an `imageKey` from `search_merchants` or an uploaded photo, on every existing entry with a matching description. Notes, categories and rules stay as they are. Entries with an icon, emoji or color someone chose keep it. Returns how many entries changed. Needs `ledger:edit`.
- `whoami`: the email address of the account the connection belongs to, for labeling the connection.
- `upcoming_charges`: subscriptions and other recurring entries with their next charge and `scheduleId`, plus the monthly cost.
- `list_schedules`: every repeating entry's schedule, active, paused or finished, with its ID, version, amount, cadence, next charge, end date and any charges due but not posted yet.
- `update_schedule`: changes a schedule's future charges with `scheduleId`, `expectedVersion` and a `patch` of `nextDate`, `dayOfMonth`, `every`, `interval`, `amount` or `until`. Moving a monthly payment from the 1st to the 28th needs only `nextDate`: later charges follow it. Entries already posted stay as they are. A `nextDate` starts a finished schedule again.
- `correct_posted_charge`: corrects the `amount`, `date` or `timestamp` of one charge a repeating entry already posted, with its `entryId` and `expectedVersion`. The schedule keeps its planned day and amount: a check planned for the 28th that cleared on the 1st leaves every later one on the 28th. Returns the entry and its schedule. Needs `ledger:read` and `ledger:edit`. A later charge that is due but not posted yet has to post first.
- `pause_schedule`, `resume_schedule` and `stop_schedule`: pause a schedule until you resume it or until `resumeOn`, resume it at its next regular charge, or end it. All schedule changes need `ledger:read` and `ledger:edit`. A schedule with charges in `due` refuses a change until opening the phone app posts them, or `skipDue: true` drops them.
- `list_tags`: the person's tags, each with its ID and how many live entries carry it.
- `log_entry`: adds one expense or income, optionally repeating (`repeat` with `every`, `interval` and `until`) and tagged with up to 10 `tags`. `merchantId` reuses an existing merchant's name and artwork, `note: null` saves it with no merchant, and `details` holds a separate note.
- `preview_import`: checks a batch of up to 100 statement rows without writing anything, returning ready rows to import, likely duplicates with their matches, and unresolved rows with their problems. Pass `category: null` to leave a category blank and never infer one; leave transfers between their own accounts to `log_transfer`. Previewing is free.
- `import_transactions`: imports only the rows the person approved from `preview_import`, passing each approved `row` unchanged, with `allowDuplicate: true` for duplicates they approve. Any problem or unapproved duplicate refuses the whole batch. Retrying with the same `idempotencyKey` and rows does not write a row twice or bring back a deleted entry. Importing needs Outlayr Pro.
- `update_entry`: changes an entry's amount, currency, kind, merchant, note, details, category, account or date, and returns its new version. Changing the merchant keeps the category, and `note: null` clears the merchant and its artwork. A purchase in installments and its fees go through `update_installment_plan`.
- `delete_entry`: deletes an entry and the rows that go with it, such as a linked transfer or an installment purchase. Neither this nor `update_entry` touches an entry that still carries a repeating schedule: use the schedule tools.

For an exact time on `log_entry`, `update_entry`, `log_transfer` or a `preview_import` row, send `timestamp` with an offset or `Z`, such as `2026-10-10T12:35:00-04:00`. Reads return the UTC instant alongside the ledger `date`. For a new time, any supplied date must match the timestamp in the ledger's time zone. On an edit, repeating the filed date alone preserves the original time. After a successful `log_entry` or `log_transfer`, retry with the same idempotency key, date and timestamp even if the ledger's time zone has changed. For `update_entry`, always use the latest `expectedVersion`.

Reuse an idempotency key when retrying a create or `mark_account_checked`. Reuse the same `idempotencyKey` and rows when retrying `import_transactions`. Send the version from the latest read as `expectedVersion` when updating.

Reading is free on every plan. Tools that add, change, or delete need Outlayr Pro, except `remove_merchant_rule`, so people keep control of their rules after Pro ends. On the free plan those tools return an error saying so, with where to upgrade. The read tools see what the person's devices last synced.

## 4. Subscribe to webhooks

The same access token can send the person's ledger events to an outbound webhook, such as a Zapier catch hook. Subscribing needs `ledger:read` and Outlayr Pro:

```http
POST {origin}/hooks/subscriptions
Authorization: Bearer <access_token>
Content-Type: application/json

{"url": "https://hooks.zapier.com/hooks/catch/1/abc", "secret": "a long random string"}

HTTP/1.1 201 Created
{"id": "<endpoint_id>"}
```

`url` must be an https URL. `secret` is 32 to 128 characters and signs each delivery; Outlayr never returns it again. Each entry filed after the subscription was made and dated in the past week is sent as an `entry.filed` event: JSON with `id`, `type`, `createdAt` and `data.entry`, which holds `id`, `date`, `amount`, `currency`, `income`, `note`, `category` and `account`. A subscription made with a connection ends when that connection is disconnected. Subscribing the same URL again returns the existing subscription and its `id`, and replaces its secret.

```http
DELETE {origin}/hooks/subscriptions/<endpoint_id>
Authorization: Bearer <access_token>
```

Unsubscribing needs `ledger:read` but not Pro. It answers `204` even when the ID is unknown or belongs to someone else, so a retry is safe. A token without `ledger:read` is refused. Errors are `{"error": "<code>", "message": "<sentence>"}`.

## Not supported

- auth.md agent registration (`identity_endpoint`, ID-JAG, `service_auth`, anonymous). The `agent_auth` block in the authorization server metadata only points back to this page.
- Client credentials and API keys.

## Without signing in

Product facts need no account: https://tryoutlayr.com/llms.txt, or the public MCP server at https://tryoutlayr.com/mcp.

Questions: support@tryoutlayr.com
