import { createFileRoute } from "@tanstack/react-router";

import { Webhooks } from "@/components/dashboard/settings/webhooks";
import { warmWebhooksState } from "@/lib/account-state";

export const Route = createFileRoute("/_account/_app/settings/connections_/webhooks")({
    component: Webhooks,
    // The Settings parent loader does not rerun between its children, so the leaf warms its own query.
    loader: ({ context }) => warmWebhooksState(context.queryClient),
});
