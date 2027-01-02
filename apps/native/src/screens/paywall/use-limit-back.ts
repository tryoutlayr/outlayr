import { useNavigation, useRoute, useRouter } from "expo-router";
import { CommonActions } from "expo-router/react-navigation";
import { useState } from "react";

import { BALANCES_ACCOUNTS } from "@/domain/balances";
import type { LimitOffer } from "@/domain/paywall-limit";
import type { PaywallTrigger } from "@/domain/paywall-trigger";
import type { TranslationKey } from "@/i18n/catalog";

const ACCOUNT_EDITORS: ReadonlySet<string> = new Set(["accounts/create", "accounts/[accountId]/edit"]);

interface LimitBack {
    label: TranslationKey;
    onPress: () => void;
}

/** These limits open from tabs, forms, voice and Settings, so the button names only what it can really go back to. */
export function useLimitBack(kind: LimitOffer["kind"], trigger: typeof PaywallTrigger.Type): LimitBack {
    const router = useRouter();
    const navigation = useNavigation();
    const { key } = useRoute();
    // The first render runs before this screen is in the navigator's state, so "one below the top" would skip a route.
    const [below] = useState(() => {
        const routes = navigation.getState()?.routes ?? [];
        const own = routes.findIndex((route) => route.key === key);
        return routes.at(own === -1 ? -1 : own - 1);
    });

    // An installment plan is not an ordinary expense, so its scanner gets plain Back instead of the entry form.
    if (kind === "captures" && below?.name !== "installments/scan") {
        return { label: "pro.limit.captures.back", onPress: () => router.dismissTo("/transactions/create") };
    }
    // The Log's own offer goes back to the Log, not to the accounts.
    if (kind === "accounts" && trigger !== "regular_accounts" && below?.name === "(tabs)") {
        return { label: "pro.limit.accounts.back", onPress: () => router.dismissTo(BALANCES_ACCOUNTS) };
    }
    if (kind === "currencies" && below !== undefined && ACCOUNT_EDITORS.has(below.name)) {
        return {
            label: "pro.limit.currencies.back",
            onPress: () => {
                navigation.dispatch({ ...CommonActions.setParams({ pickCurrency: "1" }), source: below.key });
                router.back();
            },
        };
    }
    return { label: "pro.limit.back", onPress: () => router.back() };
}
