import { useNavigation, useRouter } from "expo-router";
import { CommonActions } from "expo-router/react-navigation";
import { useState } from "react";

import { BALANCES_ACCOUNTS } from "@/domain/balances";
import type { LimitOffer } from "@/domain/paywall-limit";
import type { TranslationKey } from "@/i18n/catalog";

const ACCOUNT_EDITORS: ReadonlySet<string> = new Set(["accounts/create", "accounts/[accountId]/edit"]);

interface LimitBack {
    label: TranslationKey;
    onPress: () => void;
}

/** These limits open from tabs, forms, voice and Settings, so the button names only what it can really go back to. */
export function useLimitBack(kind: LimitOffer["kind"]): LimitBack {
    const router = useRouter();
    const navigation = useNavigation();
    const [below] = useState(() => {
        const state = navigation.getState();
        return state?.routes[state.index - 1];
    });

    if (kind === "captures") {
        return { label: "pro.limit.captures.back", onPress: () => router.replace("/transactions/create") };
    }
    if (kind === "accounts" && below?.name === "(tabs)") {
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
