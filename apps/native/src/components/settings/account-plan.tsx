import { useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { LinkRow } from "@/components/list/list-row";
import { FreePlanCard } from "@/components/settings/free-plan-card";
import { ProPlan } from "@/components/settings/plan-card";
import { ProFirstMonthRows } from "@/components/settings/pro-first-month-rows";
import { SettingsCard } from "@/components/settings/settings-card";
import { useRevenueCat } from "@/contexts/revenuecat-context";
import { paywallHref } from "@/domain/paywall-trigger";
import { useLongWait } from "@/hooks/use-long-wait";
import { useProLocked } from "@/hooks/use-pro-locked";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { proTermAtom, UNKNOWN_PRO_TERM } from "@/lib/pro-status";
import { usePageRouter } from "@/navigation/page-router";
import { accountExitAtom } from "@/state/account-exit";

/** The plan's place on the account page, signed in or out. */
export function AccountPlan() {
    const { kind } = useRevenueCat();
    const locked = useProLocked();
    if (kind === "pro") {
        return <HeldPlan />;
    }
    return locked ? <FreePlanCard /> : <UnknownPlan />;
}

const useOpenPlan = () => {
    const pages = usePageRouter();
    return () => pages.push(paywallHref("settings"));
};

function HeldPlan() {
    const onOpen = useOpenPlan();
    const { accountId } = useAuthSession();
    // Signing out ends the session before the page lets go of the person.
    const leaving = useAtomValue(accountExitAtom)?.step === "running";
    const { fixPaymentUrl, held, manageUrl } = AsyncResult.getOrElse(
        useAtomValue(proTermAtom(true)),
        () => UNKNOWN_PRO_TERM
    );
    return (
        <>
            <ProPlan
                fixPaymentUrl={fixPaymentUrl}
                held={held}
                manageUrl={manageUrl}
                onOpen={onOpen}
                signedOut={accountId === null && !leaving}
            />
            <ProFirstMonthRows />
        </>
    );
}

function UnknownPlan() {
    const onOpen = useOpenPlan();
    const entitlement = useRevenueCat();
    const pending = entitlement.kind === "unresolved" && entitlement.pending;
    const checking = useLongWait(pending);
    if (checking) {
        return <PlanRow onOpen={onOpen} state="checking" />;
    }
    return <PlanRow onOpen={onOpen} state={entitlement.kind === "unresolved" && !pending ? "unconfirmed" : null} />;
}

const PLAN_STATE = { checking: "pro.checking", unconfirmed: "pro.status.unconfirmed" } as const;

/** Names no plan until the store does: "Free" would be wrong for someone who pays. */
export function PlanRow({ onOpen, state }: { onOpen: () => void; state: keyof typeof PLAN_STATE | null }) {
    const t = useTranslation();
    return (
        <SettingsCard>
            <LinkRow
                icon="CreditCard"
                onPress={onOpen}
                title={t("settings.panel.plan")}
                value={state === null ? undefined : t(PLAN_STATE[state])}
            />
        </SettingsCard>
    );
}
