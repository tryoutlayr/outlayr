import { useFocusEffect, useLocalSearchParams, useNavigation, useRoute } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import type { NavigationProp, ParamListBase } from "expo-router/react-navigation";
import { useState } from "react";

import { useOnMount } from "@/lib/lifecycle";
import { usePageRouter } from "@/navigation/page-router";

export interface ShownSecret {
    kind: "signing" | "token";
    value: string;
}

type Navigation = NavigationProp<ParamListBase>;

const ADD = "settings/integrations/webhooks/add";
const ADDRESS = "settings/integrations/webhooks/address";
const SECRET = "settings/integrations/webhooks/secret";

const sessions = new Map<string, WebhookSession>();
let lastId = 0;

/**
 * One open webhooks page and the one secret it may be making. The page's sheets are routes of their own and reach it by
 * its id, so a link straight to a sheet finds none, and the secret itself never travels in a route's params.
 */
class WebhookSession {
    readonly id = String((lastId += 1));
    private minting = false;
    /** From sending the stack to a sheet until a screen of this page has focus: a second push would stack two. */
    private moving = false;
    private onSecret: ((from: string | undefined) => void) | null = null;
    /** The route of the sheet that asked for the secret. */
    private askedBy: string | undefined = undefined;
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

    /** The secret, for the first sheet that is on screen to show it. */
    claim(route: string) {
        // A link can open the sheet before there is a secret: it must not keep the next one from its own sheet.
        if (this.value === null) {
            return null;
        }
        this.shownBy ??= route;
        return this.shownBy === route ? this.value : null;
    }

    startMove() {
        if (this.moving) {
            return false;
        }
        this.moving = true;
        return true;
    }

    show(secret: ShownSecret, askedBy?: string) {
        this.value = secret;
        this.askedBy = askedBy;
        this.present();
    }

    /** Nothing once the page is gone: its secret goes with it. */
    present() {
        if (this.value !== null && this.shownBy === null && !this.moving) {
            this.onSecret?.(this.askedBy);
        }
    }

    focused() {
        this.moving = false;
        this.present();
    }

    open(onSecret: (from: string | undefined) => void) {
        this.onSecret = onSecret;
        sessions.set(this.id, this);
        return () => {
            this.onSecret = null;
            sessions.delete(this.id);
        };
    }
}

export type { WebhookSession };

/** How a page's secret gets its sheet: over the page, in place of the sheet that asked for it, or later. */
export function secretPlace(top: string | undefined, page: string, askedBy?: string): "push" | "replace" | "wait" {
    if (top === page) {
        return "push";
    }
    return top !== undefined && top === askedBy ? "replace" : "wait";
}

/** The stack that holds the page's sheets, and what they cover there: the page, or the tabs when it is in a pane. */
function sheetStack(own: Navigation, page: string) {
    let navigation: Navigation | undefined = own;
    while (navigation !== undefined) {
        const state = navigation.getState();
        if (state?.routeNames.includes(ADD)) {
            const under = navigation === own ? undefined : state.routes.find(({ name }) => name === "(tabs)");
            return { key: under?.key ?? page, navigation };
        }
        navigation = navigation.getParent();
    }
    return { key: page, navigation: own };
}

/**
 * The page's own session and the ways to open its sheets. They go straight to the stack, because the router queues its
 * calls and runs them against whatever is on top by then.
 */
export function useWebhookSession() {
    const own = useNavigation<Navigation>();
    const route = useRoute();
    const [{ key, navigation }] = useState(() => sheetStack(own, route.key));
    const [session] = useState(() => new WebhookSession());
    const params = { session: session.id };

    useOnMount(() =>
        session.open((askedBy) => {
            const state = navigation.getState();
            const top = state?.routes[state.index]?.key;
            const place = secretPlace(top, key, askedBy);
            if (state !== undefined && place !== "wait" && session.startMove()) {
                navigation.dispatch({ ...StackActions[place](SECRET, params), source: top, target: state.key });
            }
        })
    );
    useFocusEffect(() => session.focused());

    const openSheet = (name: string, extra?: { id: string }) => {
        const state = navigation.getState();
        if (state?.routes[state.index]?.key === key && session.startMove()) {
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
    const router = usePageRouter();
    const [session] = useState(() => (id === undefined ? null : (sessions.get(id) ?? null)));
    useOnMount(() => {
        if (session === null) {
            router.replace("/settings/integrations/webhooks");
        }
        return undefined;
    });
    useFocusEffect(() => session?.focused());
    return session;
}
