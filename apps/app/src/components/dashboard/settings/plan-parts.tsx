import { api } from "@outlayr/backend/convex/_generated/api";
import { wall } from "@outlayr/money/ledger-zone";
import { useMutation } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useContext } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useRecovery } from "@/components/ui/recovery";
import { toast } from "@/components/ui/toast";
import type { planQuery } from "@/lib/account-state";
import { billingDate, billingDay } from "@/lib/billing-date";
import { convexClient } from "@/lib/convex";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

const DAY_MS = 86_400_000;

export const STORE_URL = {
    app_store: "https://apps.apple.com/account/subscriptions",
    play_store: "https://play.google.com/store/account/subscriptions",
} as const;

type PlanQueryFn = NonNullable<(typeof planQuery)["queryFn"]>;
export type Held = NonNullable<Awaited<ReturnType<PlanQueryFn>>>;

export function isManagedStore(store: string | null): store is keyof typeof STORE_URL {
    return store === "app_store" || store === "play_store";
}

export function Figure({ children }: { children: ReactNode }) {
    return <span className="text-app-label font-mono tabular-nums">{children}</span>;
}

export function useFormat() {
    const { locale } = useLocale();
    const { timeZone } = useContext(LedgerSettingsContext);
    const { ledger } = useDashboard();
    const zone = timeZone ?? "UTC";
    const at = (ms: number) => (timeZone === null ? wall(ms, ledger.offsetAt(ms)).getTime() : ms);
    return {
        date: (ms: number) => billingDate(at(ms), locale, zone),
        day: (ms: number) => billingDay(at(ms), locale, zone),
        money: (amount: number, currency: string) =>
            new Intl.NumberFormat(locale, { currency, style: "currency" }).format(amount),
    };
}

export function usePortal(upgrade?: { country: string | null }, options?: { toast?: boolean }) {
    const { failed } = useIntlayer("plan");
    const recovery = useRecovery();
    const notify = options?.toast !== false;
    const mutation = useMutation({
        mutationFn: async () => {
            const url = await convexClient().action(
                api.billing.openPortal,
                upgrade ? { country: upgrade.country, flow: "upgrade" } : {}
            );
            if (!url) {
                throw new Error("No billing portal URL");
            }
            return url;
        },
        onError: (error) => {
            if (!recovery.fail(error) && notify) {
                toast.error(failed.value);
            }
        },
        onMutate: () => {
            recovery.clear();
        },
        onSuccess: (url) => {
            window.location.assign(url);
        },
    });
    return { ...mutation, recovery };
}

export function daysUntil(ms: number) {
    return Math.max(0, Math.ceil((ms - Date.now()) / DAY_MS));
}
