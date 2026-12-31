import { useFocusEffect, useLocalSearchParams, useNavigation, useRoute, useRouter } from "expo-router";
import { useState } from "react";

import { useOnMount } from "@/lib/lifecycle";

export interface ShownSecret {
    kind: "signing" | "token";
    value: string;
}

const SHEETS: ReadonlySet<string> = new Set([
    "settings/integrations/webhooks/add",
    "settings/integrations/webhooks/address",
]);

const sessions = new Map<string, WebhookSession>();
let lastId = 0;

/**
 * One open webhooks page and the one secret it may be making. The page's sheets are routes of their own and reach it by
 * its id, so a link straight to a sheet finds none, and the secret itself never travels in a route's params.
 */
class WebhookSession {
    readonly id = String((lastId += 1));
    private minting = false;
    private onSecret: (() => void) | null = null;
    private presented = false;
    private value: ShownSecret | null = null;

    /** False while another secret is on its way or on screen: a second save would replace it before it is copied. */
    begin() {
        if (this.minting) {
            return false;
        }
        this.minting = true;
        return true;
    }

    end() {
        this.minting = false;
        this.presented = false;
        this.value = null;
    }

    get busy() {
        return this.minting;
    }

    get secret() {
        return this.value;
    }

    /** Whether a secret still waits for its sheet. */
    get waiting() {
        return this.value !== null && !this.presented;
    }

    markPresented() {
        this.presented = true;
    }

    show(secret: ShownSecret) {
        this.value = secret;
        this.present();
    }

    /** Nothing once the page is gone: its secret goes with it. */
    present() {
        if (this.waiting) {
            this.onSecret?.();
        }
    }

    open(onSecret: () => void) {
        this.onSecret = onSecret;
        sessions.set(this.id, this);
        return () => {
            this.onSecret = null;
            sessions.delete(this.id);
        };
    }
}

export type { WebhookSession };

interface StackState {
    index: number;
    routes: readonly { key: string; name: string }[];
}

/** How a page's secret gets its sheet: over the page, in place of the page's own sheet, or later. */
export function secretPlace({ index, routes }: StackState, pageKey: string): "push" | "replace" | "wait" {
    const top = routes[index];
    if (top?.key === pageKey) {
        return "push";
    }
    const ownSheet = top !== undefined && SHEETS.has(top.name) && routes[index - 1]?.key === pageKey;
    return ownSheet ? "replace" : "wait";
}

export function useWebhookSession(): WebhookSession {
    const navigation = useNavigation();
    const router = useRouter();
    const { key } = useRoute();
    const [session] = useState(() => new WebhookSession());

    useOnMount(() =>
        session.open(() => {
            const state = navigation.getState();
            const place = state === undefined ? "wait" : secretPlace(state, key);
            if (place === "wait") {
                return;
            }
            session.markPresented();
            router[place]({ params: { session: session.id }, pathname: "/settings/integrations/webhooks/secret" });
        })
    );
    useFocusEffect(() => session.present());

    return session;
}

/** The session of the page that opened this sheet. Without one the page takes the sheet's place. */
export function useSheetSession(): WebhookSession | null {
    const { session: id } = useLocalSearchParams<{ session?: string }>();
    const router = useRouter();
    const [session] = useState(() => (id === undefined ? null : (sessions.get(id) ?? null)));
    useOnMount(() => {
        if (session === null) {
            router.replace("/settings/integrations/webhooks");
        }
        return undefined;
    });
    useFocusEffect(() => session?.present());
    return session;
}
