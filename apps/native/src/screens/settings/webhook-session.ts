import { useFocusEffect, useLocalSearchParams, useNavigation, useRoute, useRouter } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import { useState } from "react";

import { useOnMount } from "@/lib/lifecycle";

export interface ShownSecret {
    kind: "signing" | "token";
    value: string;
}

const ADD = "settings/integrations/webhooks/add";
const ADDRESS = "settings/integrations/webhooks/address";
const SECRET = "settings/integrations/webhooks/secret";
const SHEETS: ReadonlySet<string> = new Set([ADD, ADDRESS]);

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
    /** The route of the sheet that shows the secret. */
    private shownBy: string | null = null;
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
        this.shownBy = null;
        this.value = null;
    }

    get busy() {
        return this.minting;
    }

    /** The secret, for the one route that shows it. */
    secretFor(route: string) {
        return this.shownBy === null || this.shownBy === route ? this.value : null;
    }

    /** Only from a sheet on screen: one that closed before it was drawn leaves the secret for the next. */
    claim(route: string) {
        this.shownBy ??= route;
    }

    show(secret: ShownSecret) {
        this.value = secret;
        this.present();
    }

    /** Nothing once the page is gone: its secret goes with it. */
    present() {
        if (this.value !== null && this.shownBy === null) {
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

/**
 * The page's own session and the ways to open its sheets. They go straight to the stack, because the router queues its
 * calls and runs them against whatever is on top by then.
 */
export function useWebhookSession() {
    const navigation = useNavigation();
    const { key } = useRoute();
    const [session] = useState(() => new WebhookSession());
    const params = { session: session.id };

    useOnMount(() =>
        session.open(() => {
            const state = navigation.getState();
            const place = state === undefined ? "wait" : secretPlace(state, key);
            if (state === undefined || place === "wait") {
                return;
            }
            navigation.dispatch({
                ...StackActions[place](SECRET, params),
                source: state.routes[state.index]?.key,
                target: state.key,
            });
        })
    );
    useFocusEffect(() => session.present());

    // A second tap finds the first one's sheet on top.
    const openSheet = (name: string, extra?: { id: string }) => {
        const state = navigation.getState();
        if (state?.routes[state.index]?.key === key) {
            navigation.dispatch({ ...StackActions.push(name, { ...params, ...extra }), target: state.key });
        }
    };

    return {
        openAdd: () => {
            if (!session.busy) {
                openSheet(ADD);
            }
        },
        openAddress: (id: string) => openSheet(ADDRESS, { id }),
        session,
    };
}

/** Closes this sheet and never what a link opened over it. */
export function useCloseSheet() {
    const navigation = useNavigation();
    const { key } = useRoute();
    return () => {
        const state = navigation.getState();
        if (state !== undefined) {
            navigation.dispatch({ ...StackActions.pop(), source: key, target: state.key });
        }
    };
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
