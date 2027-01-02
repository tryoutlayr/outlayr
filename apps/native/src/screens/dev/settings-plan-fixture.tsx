import type { HeldPlan } from "@outlayr/money/pro-catalog";
import { useLocalSearchParams } from "expo-router";

import { PlanRow } from "@/components/settings/account-plan";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { LimitRow } from "@/components/settings/free-plan-card";
import { ProPlan } from "@/components/settings/plan-card";
import type { ProPlanProps } from "@/components/settings/plan-card";
import { FirstMonthCard } from "@/components/settings/pro-first-month-rows";
import type { FirstMonthCardProps } from "@/components/settings/pro-first-month-rows";
import { SettingsCard } from "@/components/settings/settings-card";
import type { HeldProduct } from "@/domain/held-products";
import { FREE_ACCOUNTS, FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
import type { ProStatus } from "@/domain/pro-status";
import { useTranslation } from "@/i18n/context";
import { AccountOri } from "@/screens/settings/account-ori";
import { UsageView } from "@/screens/settings/usage";

const noop = () => undefined;

const STORE = "https://apps.apple.com/account/subscriptions";

const holding = (plan: HeldPlan, status: ProStatus): HeldProduct => ({
    plan,
    productId: `${plan.tier}-${plan.period}`,
    status,
});

const PRO: ProPlanProps = {
    fixPaymentUrl: null,
    held: [holding({ period: "monthly", tier: "pro" }, { kind: "renews", on: new Date(2027, 0, 4) })],
    manageUrl: STORE,
    onOpen: noop,
    signedOut: false,
};
const LIFETIME = holding({ period: "lifetime", tier: "pro" }, { kind: "lifetime" });

// The store decides these, and a simulator cannot reach it.
const PLANS = {
    addon: {
        ...PRO,
        held: [LIFETIME, holding({ period: "monthly", tier: "banking" }, { kind: "renews", on: new Date(2027, 0, 4) })],
    },
    annual: {
        ...PRO,
        held: [holding({ period: "annual", tier: "pro_banking" }, { kind: "renews", on: new Date(2027, 11, 21) })],
    },
    cancelled: {
        ...PRO,
        held: [holding({ period: "monthly", tier: "pro" }, { kind: "ends", on: new Date(2027, 0, 4) })],
    },
    device: { ...PRO, signedOut: true },
    failed: { ...PRO, fixPaymentUrl: STORE },
    lifetime: { ...PRO, held: [LIFETIME], manageUrl: null },
    unread: { ...PRO, held: [], manageUrl: null },
    trial: { ...PRO, held: [holding({ period: "monthly", tier: "pro" }, { kind: "trial", on: new Date(2027, 0, 7) })] },
} satisfies Record<string, ProPlanProps>;

const FIRST_MONTH: FirstMonthCardProps = {
    // Not a store price: this page sells nothing.
    monthly: { detail: "From 21 December 2027", onPress: noop, price: "$0.00/mo", state: "ready" },
    onStep: noop,
    steps: [
        { count: 1, done: false, step: "accounts" },
        { done: false, step: "bank" },
        { done: false, step: "autolog" },
        { count: 0, done: false, step: "profiles" },
    ],
};

const SWITCHED: FirstMonthCardProps["monthly"] = {
    detail: "Monthly from 21 December 2027",
    onPress: noop,
    price: "$0.00/mo",
    state: "done",
};

/** `?limits=5` shows the plan page with that many automatic entries used, and `?limits=full` with none left. */
export default function SettingsPlanFixture() {
    const t = useTranslation();
    const { limits } = useLocalSearchParams<{ limits?: string }>();
    if (limits !== undefined) {
        return (
            <UsageView locked pro={false} signedOut used={limits === "full" ? FREE_FILLED_PER_MONTH : Number(limits)} />
        );
    }
    return (
        <AreaPage
            area="account"
            header={<AreaPicture art={<AccountOri />} caption="alex@example.com" title="Alex Medina" />}
            title={t("nav.settings.account")}
        >
            <ProPlan {...PLANS.failed} />
            <ProPlan {...PLANS.trial} />
            <ProPlan {...PLANS.cancelled} />
            <ProPlan {...PLANS.annual} />
            <FirstMonthCard {...FIRST_MONTH} />
            <FirstMonthCard {...FIRST_MONTH} monthly={SWITCHED} steps={[]} />
            <ProPlan {...PLANS.lifetime} />
            <ProPlan {...PLANS.addon} />
            <ProPlan {...PLANS.device} />
            <ProPlan {...PLANS.unread} />
            <PlanRow onOpen={noop} state="checking" />
            <PlanRow onOpen={noop} state="unconfirmed" />
            <PlanRow onOpen={noop} state={null} />
            <SettingsCard title={t("settings.freePlan.title")}>
                <LimitRow label={t("settings.freePlan.accounts")} limit={FREE_ACCOUNTS} used={FREE_ACCOUNTS + 2} />
            </SettingsCard>
        </AreaPage>
    );
}
