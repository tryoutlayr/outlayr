import * as Schema from "effect/Schema";
import { Redirect, useLocalSearchParams } from "expo-router";

import { useNow } from "@/data/use-now";
import { useAuthSession } from "@/lib/auth-session";
import { useOnMount } from "@/lib/lifecycle";
import type { WebhookEndpointId, WebhookStatusView } from "@/lib/webhook-settings";
import { useWebhookSession } from "@/screens/settings/webhook-session";
import type { ShownSecret } from "@/screens/settings/webhook-session";
import { PlanPrompts, WebhookSections, WebhooksPage } from "@/screens/settings/webhooks";

const MINUTE = 60_000;

/** Examples, not secrets: nothing accepts them. */
const SECRETS = {
    signing: { kind: "signing", value: "whsec_example_7n4Dt1m8K6w3Qs0eR5uX9H2pBcYz4LgT6" },
    token: { kind: "token", value: "olh_example_7K2p5bM9vADq8rT4sN6uY3cW1xA8QzEf5Jh" },
} as const satisfies Record<string, ShownSecret>;

const isSecret = Schema.is(Schema.Literals(["signing", "token"]));
// SAFETY: the page only hands the id back to its own sheets, which find no such address here.
const endpointId = (id: string) => id as WebhookEndpointId;

function statusFor(show: string | undefined, now: number): WebhookStatusView {
    if (show === undefined || show === "empty") {
        return { endpoints: [], inbound: null };
    }
    const inbound = { createdAt: now, hint: "A8Qz", lastUsedAt: now - 3 * MINUTE };
    if (show === "created") {
        return { endpoints: [], inbound: { createdAt: now, hint: "vP5x" } };
    }
    return {
        endpoints: [
            {
                _id: endpointId("delivered"),
                createdAt: now,
                failures: 0,
                lastDelivery: { at: now - 3 * MINUTE, status: 200 },
                url: "https://hooks.example.com/outlayr",
            },
            {
                _id: endpointId("failing"),
                createdAt: now,
                failures: 3,
                lastDelivery: { at: now - 6 * MINUTE, status: 500 },
                url: "https://finance.example.com/entries",
            },
            {
                _id: endpointId("off"),
                createdAt: now,
                disabledAt: now,
                failures: 20,
                lastDelivery: { at: now - 60 * MINUTE, status: 500 },
                url: "https://home.example.com/spending",
            },
            {
                _id: endpointId("new"),
                createdAt: now,
                failures: 0,
                url: "https://automation.example.com/hooks/catch/1234567/outlayr-entries",
            },
        ],
        inbound,
    };
}

/**
 * The webhooks page in any state: `?show=<empty|created|many|readonly|free>`, and a secret's sheet with an example in
 * it: `?show=<token|signing>`. Signed out only, because its buttons are the real ones and would replace a real token.
 */
export default function WebhooksFixture() {
    const { accountId } = useAuthSession();
    return accountId === null ? <Staged /> : <Redirect href="/settings/integrations/webhooks" />;
}

function Staged() {
    const { show } = useLocalSearchParams<{ show?: string }>();
    const { session } = useWebhookSession();
    const now = useNow();
    useOnMount(() => {
        if (isSecret(show) && session.begin()) {
            session.show(SECRETS[show]);
        }
        return undefined;
    });
    return (
        <WebhooksPage>
            {show === "free" ? (
                <PlanPrompts />
            ) : (
                <WebhookSections canManage={show !== "readonly"} status={statusFor(show, now)} />
            )}
        </WebhooksPage>
    );
}
