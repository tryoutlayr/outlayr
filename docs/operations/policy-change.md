# Publishing a policy change

Publish changes to the Terms and Privacy Policy with the behavior they describe. A feature is available when deployed and enabled. Users agree at sign-in. Routine updates, including a new subprocessor for an existing purpose, require no email or renewed acceptance.

1. Update the affected legal entries in EmDash in en, de, es, fr and pt. Keep the [import snapshot](site-content.md) under `apps/site/content/legal/` in sync while it is in use. Privacy and Terms share an effective day, stored in each entry's `effective` field and seeded from `POLICY_EFFECTIVE_DAY` in `apps/site/scripts/cms-dates.ts`. Leave it alone unless Daniel names a new effective date.
2. For material changes add a short summary in each language to `POLICY_NOTICES` in `packages/backend/confect/legal.ts`. Use the same UTC publication timestamp for `effectiveAtMs` and `postedAtMs`. When only the day is known, use its last millisecond so installs earlier that day see the summary too. Clients compare both fields to the install time. Group changes published together because a device skips summaries with a timestamp it has already seen.
3. Ship through the usual site, backend and app release paths. The native app reads summaries from `legal.notices`. “Got it” only marks the update as seen on that device. Neither the date nor that action controls feature availability.

Preserve separate choices such as AI permissions and analytics preferences. Follow the [policy update checklist](../../.agents/skills/policy-notice/SKILL.md) for changes to existing data uses or specific commitments.
