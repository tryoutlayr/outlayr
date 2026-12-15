# Incident response

What to do when user data, credentials or production may be compromised. Daniel Esteves owns this plan and runs every incident (`security-program.md`).

## What counts

- Someone who shouldn't have it may have read or changed user data, bank grants, or a secret.
- A secret leaked: in a commit, a log, a screenshot, a message.
- Production is down or misbehaving in a way that could be an attack.
- A vulnerability report arrives through GitHub private reporting (`SECURITY.md`) or a provider.

When unsure, treat it as an incident. Closing a false alarm costs little.

## Severity

| Level | Means | Start within |
|---|---|---|
| High | User data or bank grants exposed, or an attacker has access now | Immediately |
| Medium | A secret leaked or a vulnerability is exploitable, with no sign of use | Same day |
| Low | A weakness with no clear path to data | Within a week |

## Steps

1. **Record.** Open a private note with the time, what was seen and where. Keep adding to it as you go; it becomes the review.
2. **Contain.** Revoke sessions, provider tokens and deploy keys that may be compromised, and rotate any exposed secret. The auth secret is the exception: it seals every Plaid grant and the stored Apple, Google and Notion access and refresh tokens, nothing re-seals them, and no tool yet disconnects every user's grants at once (open item in `security-program.md`). Rotating it first would leave those connections live at the providers with no way to close them. If it leaks: pause new bank links at once, and take the backend offline if there is any sign the secret is being used. Revoke the Plaid items and provider tokens within 24 hours, then rotate even if some are left, and note which in the record. Rotation signs everyone out, but treat Convex tokens already issued as valid for up to 24 hours (`CONVEX_JWT_SECONDS`), so keep the backend offline for that window if they may be stolen. Take any other service offline if it is leaking data.
3. **Assess.** Work out which users, which data and which time window, from Convex logs in PostHog (90 days) and server errors in PostHog Error Tracking, see `backend-logs.md`, provider dashboards, the GitHub security log and GitHub Actions run history.
4. **Notify.**
   - Plaid, when bank data or Plaid credentials may be involved: email security@plaid.com promptly, as the Plaid Developer Policy requires, and meet any shorter window in the Plaid agreement.
   - Other providers whose credentials or data are involved, per their terms.
   - Regulators and affected users where the law requires it. GDPR: tell the supervisory authority without undue delay and within 72 hours of becoming aware where feasible, unless the breach is unlikely to put people at risk; tell affected people without undue delay when it is likely to put them at high risk, unless an Article 34 exception applies. Email the affected accounts directly with what happened, what data, and what they should do; there is no built-in breach mailer, so send it through the email provider. The `policy-notice` skill only decides whether a policy update is also needed.
5. **Fix.** Close the cause, ship the fix, and confirm the attack path no longer works.
6. **Review.** Within two weeks, write what happened, why, and what changes. Add new risks to the register in `security-program.md`.

## Contacts

- Vulnerability reports: GitHub private vulnerability reporting on the repo.
- Plaid security incidents: security@plaid.com. Everything else: the Support page in the Plaid dashboard.

## Review

Reviewed with each risk assessment, at least yearly, and after every incident.
