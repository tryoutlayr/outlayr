import * as Effect from "effect/Effect";

import { useAuthSession } from "@/lib/auth-session";
import { useMirror } from "@/lib/lifecycle";
import { posthog, resetAnalyticsIdentity } from "@/lib/posthog";
import { createCommand, SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { fireAtomCommand } from "@/state/use-atom-action";

const posthogReadyCommand = createCommand({
    execute: (client: NonNullable<typeof posthog>) => Effect.tryPromise(() => client.ready()),
    label: "posthog:ready",
});

export function usePostHogIdentity(ready: boolean) {
    const { accountId, gate } = useAuthSession();
    useMirror([accountId, gate, ready], () => {
        const client = posthog;
        if (!ready || client === null || (accountId === null && gate !== "signed-out")) {
            return;
        }
        let live = true;
        fireAtomCommand(
            appAtomRegistry,
            posthogReadyCommand,
            client,
            {
                onSuccess: () => {
                    if (!live) {
                        return;
                    }
                    const current = client.getDistinctId();
                    // identify links the previous identity, so a different account needs a fresh anonymous ID.
                    if (current !== accountId && current !== client.getAnonymousId()) {
                        resetAnalyticsIdentity();
                    }
                    if (accountId !== null) {
                        client.identify(accountId);
                    }
                },
            },
            SILENT
        );
        return () => {
            live = false;
        };
    });
}
