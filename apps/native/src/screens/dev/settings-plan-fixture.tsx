import type { HeldPlan } from "@outlayr/money/pro-catalog";
import { useLocalSearchParams } from "expo-router";

import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { ProPlan } from "@/components/settings/plan-card";
import type { ProPlanProps } from "@/components/settings/plan-card";
import { FirstMonthCard } from "@/components/settings/pro-first-month-rows";
import type { FirstMonthCardProps } from "@/components/settings/pro-first-month-rows";
import type { HeldProduct } from "@/domain/held-products";
import { FREE_FILLED_PER_MONTH } from "@/domain/pro-limits";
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
    loading: { ...PRO, held: [], manageUrl: null },
    trial: { ...PRO, held: [holding({ period: "monthly", tier: "pro" }, { kind: "trial", on: new Date(2027, 0, 7) })] },
} satisfies Record<string, ProPlanProps>;

const FIRST_MONTH: FirstMonthCardProps = {
    // Not a store price: this page sells nothing.
    monthly: { detail: "From 21 December 2027", onPress: noop, price: "$0.00/mo" },
    onStep: noop,
    steps: [
        { count: 1, done: false, step: "accounts" },
        { done: false, step: "bank" },
        { done: false, step: "autolog" },
        { count: 0, done: false, step: "profiles" },
    ],
};

/** `?limits=5` shows the plan page with that many automatic entries used. */
export default function SettingsPlanFixture() {
    const t = useTranslation();
    const { limits } = useLocalSearchParams<{ limits?: string }>();
    if (limits !== undefined) {
        return <UsageView locked pro={false} signedOut used={Math.min(FREE_FILLED_PER_MONTH, Number(limits))} />;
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
            <ProPlan {...PLANS.lifetime} />
            <ProPlan {...PLANS.addon} />
            <ProPlan {...PLANS.device} />
            <ProPlan {...PLANS.loading} />
        </AreaPage>
    );
}
