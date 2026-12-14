---
name: policy-notice
description: Keep the published Terms, Privacy Policy and informational in-app updates accurate when Outlayr changes its data practices, providers, plans or terms.
---

# Policy updates

Routine changes, including adding a subprocessor for an existing purpose, go live on deploy. Initial acceptance is enough. Never queue a policy email, ask for a send date or production mail history, schedule a waiting period, or make access depend on seeing a notice. There is no monthly batch.

## Review the change

Compare the change with the published documents, even if the diff has no legal files. Check what data leaves a device, who receives it, why, retention, user controls, and changes to plans, prices, rights or obligations.

- If the text still describes the behavior, there is nothing to publish. This includes a new analytics event within a disclosed category with only the disclosed kinds of detail.
- If the text changes, [publish it with the feature](../../../docs/operations/policy-change.md). Explain material changes in the app. A new optional feature can explain its data use on first use.
- Keep permissions independent. For example, preserve the AI provider choices and ask in the app before a materially different use of existing data. A policy update does not grant permission.
- Check specific commitments separately, such as removing a material Pro benefit, a shutdown, or an incident under the [incident response plan](../../../docs/operations/incident-response.md). Identify the actual commitment if one applies.

When reporting a policy change, say what was updated and whether a separate permission applies. No routine PR or release verdict is needed.
