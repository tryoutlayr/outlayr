import { useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import { useRef, useState } from "react";
import { Alert, Platform, View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { SettingsCard } from "@/components/settings/settings-card";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import type { IconTint } from "@/components/settings/settings-solid-icons";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { NO_PLANS } from "@/domain/pro-plans";
import type { ProSetupRow, ProSetupStep } from "@/domain/pro-setup";
import { inSetupWindow } from "@/domain/pro-setup";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { paywallPlansAtom } from "@/lib/paywall-plans";
import { posthog } from "@/lib/posthog";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { DEVICE_STORE } from "@/screens/paywall/use-paywall-flow";
import {
    PRO_SETUP_TITLE,
    setupValueOf,
    useProSetupStepPress,
    useProSetupSteps,
} from "@/screens/paywall/use-pro-setup-steps";
import { SILENT } from "@/state/atom-command";
import { buyPlanCommand } from "@/state/settings-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

/** Sync has its own row on the account page, right below. */
type ListedStep = Exclude<ProSetupStep, "sync">;

type ListedRow = ProSetupRow & { readonly step: ListedStep };

const STEP_ICON = {
    accounts: { icon: "CreditCard", tint: "teal" },
    autolog: { icon: "Wallet01", tint: "stone" },
    bank: { icon: "Landmark", tint: "purple" },
    profiles: { icon: "UserGroup", tint: "purple" },
} as const satisfies Record<ListedStep, { icon: SettingsIconName; tint: IconTint }>;

export interface FirstMonthCardProps {
    onStep: (step: ListedStep) => void;
    monthly: { detail: string; onPress: () => void; price?: string; state: "busy" | "done" | "ready" } | null;
    steps: readonly ListedRow[];
}

function MonthlyRow({ detail, onPress, price, state }: NonNullable<FirstMonthCardProps["monthly"]>) {
    const t = useTranslation();
    const ready = state === "ready";
    const row = (
        <LinkRow
            detail={detail}
            icon="Calendar01"
            onPress={ready ? onPress : undefined}
            tint="green"
            title={t("pro.setup.switch")}
            value={price}
        />
    );
    return ready ? (
        row
    ) : (
        <View
            accessibilityRole="button"
            accessibilityState={{ busy: state === "busy", disabled: true }}
            accessible
            className={state === "busy" ? "opacity-50" : undefined}
        >
            {row}
        </View>
    );
}

export function FirstMonthCard({ monthly, onStep, steps }: FirstMonthCardProps) {
    const t = useTranslation();
    return (
        <SettingsCard>
            {steps.map((row) => (
                <LinkRow
                    key={row.step}
                    {...STEP_ICON[row.step]}
                    onPress={() => onStep(row.step)}
                    title={t(PRO_SETUP_TITLE[row.step])}
                    value={setupValueOf(row, t)}
                />
            ))}
            {monthly === null ? null : <MonthlyRow {...monthly} />}
        </SettingsCard>
    );
}

/** Month one's open steps and the annual-to-monthly switch, under the plan. */
export function ProFirstMonthRows() {
    const t = useTranslation();
    const { language } = useLanguage();
    const entitlement = useRevenueCat();
    const { accountId, billingId } = useAuthSession();
    const now = useNow();
    const term = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(entitlement.kind !== "unconfigured")),
        () => UNKNOWN_PRO_TERM
    );
    const plans = AsyncResult.getOrElse(
        useAtomValue(paywallPlansAtom({ accountId: billingId, attempt: 0 })),
        () => NO_PLANS
    );
    const steps = useProSetupSteps(term.banking).filter((row): row is ListedRow => !row.done && row.step !== "sync");
    const press = useProSetupStepPress("settings");
    const [busy, setBusy] = useState(false);
    const [switchedOn, setSwitchedOn] = useState<number | null>(null);
    const startedOn = useRef(0);
    const buy = useAtomAction(
        buyPlanCommand,
        {
            onFailure: () => Alert.alert(t("pro.failedBody")),
            onSettled: () => setBusy(false),
            onSuccess: ({ outcome }) => {
                posthog?.capture("plan_switch_monthly", { outcome });
                if (outcome === "pro") {
                    setSwitchedOn(startedOn.current);
                    return;
                }
                if (outcome !== "cancelled") {
                    Alert.alert(t("pro.failedBody"));
                }
            },
        },
        SILENT
    );

    const tier = term.plan?.tier;
    const monthly =
        tier === "pro" || tier === "pro_banking" ? plans[tier].find((plan) => plan.period === "monthly") : undefined;
    const renewsOn = term.status?.kind === "renews" || term.status?.kind === "trial" ? term.status.on : null;
    const switched = switchedOn !== null;
    const switchable =
        switched ||
        (term.plan?.period === "annual" &&
            (tier === "pro" || tier === "pro_banking") &&
            renewsOn !== null &&
            term.store === DEVICE_STORE &&
            monthly !== undefined);

    const switchToMonthly = () => {
        if (monthly === undefined || busy || switched) {
            return;
        }
        startedOn.current = renewsOn?.getTime() ?? now;
        setBusy(true);
        buy({
            accountId,
            billingId,
            offer: monthly.offer,
            option:
                Platform.OS === "android"
                    ? (monthly.offer.product.subscriptionOptions?.find((option) => option.isBasePlan) ?? null)
                    : null,
            replaces: term.paidProductId ?? term.productId,
        });
    };

    const listed = inSetupWindow(term.since, now) ? steps : [];
    if (listed.length === 0 && !switchable) {
        return null;
    }
    const whenOpen = busy ? "busy" : "ready";
    const switchState = switched ? "done" : whenOpen;
    const date = formatSentenceDate(new Date(switchedOn ?? renewsOn?.getTime() ?? now), language);
    return (
        <FirstMonthCard
            monthly={
                switchable
                    ? {
                          detail: t(switched ? "pro.setup.switchMonthlyFrom" : "pro.setup.switchFrom", { date }),
                          onPress: switchToMonthly,
                          price: monthly && t("pro.setup.switchPrice", { price: monthly.priceString }),
                          state: switchState,
                      }
                    : null
            }
            onStep={press}
            steps={listed}
        />
    );
}
