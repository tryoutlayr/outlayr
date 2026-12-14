import { posthog } from "@/lib/posthog";

interface UsageEvents {
    item_deleted: {
        kind: "entry" | "transfer" | "account" | "budget" | "category" | "goal" | "purchase" | "recurring";
    };
    notification_permission: { granted: boolean };
    signed_in: { method: "apple" | "email" | "google" };
}

export type DeletedItemKind = UsageEvents["item_deleted"]["kind"];

export function trackUsage<Event extends keyof UsageEvents>(event: Event, properties: UsageEvents[Event]): void {
    posthog?.capture(event, properties);
}
