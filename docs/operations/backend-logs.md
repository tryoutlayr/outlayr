# Backend logs and errors

Convex streams two things to PostHog (project Outlayr):

| Stream | Where it lands | Who it names |
|---|---|---|
| PostHog Logs | Logs, service `outlayr`: every function run with its error message, its `console` and Effect log lines, and the deployment audit log | Whatever our log lines and error messages print, account IDs included |
| PostHog Error Tracking | Error Tracking, `$lib = convex` | The account ID only while every device and profile that reported a choice has crash reports on, else a random ID per error |

The engine's error stream always names the caller's Convex identity, so it does not post to PostHog directly. Its host is our own site (`errorRelay.ts`, routes `/decide` and `/i/v0/e/`), which checks `POSTHOG_ERROR_RELAY_KEY`, swaps the account ID for a random one unless crash reports link, keeps only an allowlist of properties with each message cut to its first line, and forwards with `POSTHOG_PROJECT_TOKEN`. A linked error that lands after an account deletion is erased like any other late write. The rule is the same veto as Share analytics: one device or profile with crash reports off, or one that has not reported a choice yet, keeps the ID out.

## Setting it up

Prereqs: the backend that has the relay is deployed, and the admin key from 1Password (see [self-hosting.md](./self-hosting.md)). Pipe secrets, never print them.

1. Generate the relay key (`openssl rand -base64 32`), keep it in 1Password next to the other Outlayr server secrets, and set it on the deployment: `npx convex env set POSTHOG_ERROR_RELAY_KEY` with the value on stdin.
2. Create both streams against the deployment URL (`https://api.tryoutlayr.com` in production):

   ```sh
   curl -s -X POST "$CONVEX_URL/api/v1/integrations" -H "Authorization: Convex $ADMIN_KEY" -H 'content-type: application/json' \
     --data-binary @- <<EOF
   {"logStreamType":"postHogLogs","apiKey":"$POSTHOG_PROJECT_TOKEN","host":"https://us.i.posthog.com","serviceName":"outlayr"}
   EOF
   curl -s -X POST "$CONVEX_URL/api/v1/integrations" -H "Authorization: Convex $ADMIN_KEY" -H 'content-type: application/json' \
     --data-binary @- <<EOF
   {"logStreamType":"postHogErrorTracking","apiKey":"$POSTHOG_ERROR_RELAY_KEY","host":"$CONVEX_SITE_URL"}
   EOF
   ```

   `CONVEX_SITE_URL` is the HTTP actions origin (`https://edge.tryoutlayr.com` in production). Never give the error stream the PostHog token or PostHog's host: that skips the relay and names every caller. A deployment holds one stream of each type, so delete an existing one before creating its replacement.
3. `GET $CONVEX_URL/api/v1/integrations` should list both as `active`. A wrong relay key fails the error stream's connection check.
4. In PostHog, Logs settings › Retention: 90 days. The setting covers the whole project, where only the backend sends logs, and applies to logs ingested after the change. Errors in Error Tracking follow the project's event retention, not this setting.
5. Prove the relay end to end: make a function fail (call a public query with an argument it rejects), then find the `$exception` in Error Tracking with the same `convex_request_id` as its failed `function_execution` log. It shows up a few minutes after the log, with a random distinct_id when no account is linked. Resolve the issue afterwards.

The Logs stream goes straight to PostHog: a relay would log its own runs back into the stream. A deployment with no email provider prints sign-in codes to its logs, so stream logs only from one that has a provider.

To stop either stream, `DELETE $CONVEX_URL/api/v1/integrations/<id>`.

## Alerts

PostHog log alerts can only notify Slack, a webhook, Teams or PagerDuty, none of which is connected, so these are insight alerts on SQL insights over the `logs` table, checked hourly over the last 70 minutes and emailed to Daniel:

- **Admin key use.** Lines with attribute `convex.topic` = `deployment_audit_log`, other than the pushes and index builds every deploy makes. The engine audits env var changes, imports, exports, table clears and deletes, deployment pauses and canonical URL changes. It does not audit `convex run` or reads from the dashboard. Insight "Convex admin key use", fires on any.
- **Refused sign-ins.** Lines containing `auth.refused`, logged by the auth hooks with the path and a 4xx status only, for sign-in, sign-up, code and password reset requests. Insight "Refused sign-ins", fires above 20. Tune the threshold on a week of traffic.

## Reading them

Logs: PostHog › Logs, or the PostHog MCP (`query-logs` with service `outlayr`). A failed function shows as a `function_execution` line at `error` level with its message and stack in the body; its `$exception` (when the error stream delivered it) has the same `convex_request_id`.

Errors the engine raises outside our code (timeouts, OCC retries exhausted, system errors) still reach Logs as failed runs.
