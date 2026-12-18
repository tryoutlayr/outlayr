import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { RecoveryStatus } from "@/components/ui/recovery";
import { SwapText } from "@/components/ui/swap-text";
import { isRecoveryError } from "@/lib/recovery";

import { SettingRow, SettingsSection } from "./parts";
import { STORE_URL, Figure, daysUntil, isManagedStore, useFormat, usePortal } from "./plan-parts";
import type { Held } from "./plan-parts";

function StoreRow({ store }: { store: keyof typeof STORE_URL }) {
    const { store: stores } = useIntlayer("plan");
    const text = stores[store];
    return (
        <SettingRow hint={text.body} label={text.title}>
            <Button
                data-setting-control=""
                render={<a aria-label={text.open.value} href={STORE_URL[store]} rel="noopener" target="_blank" />}
                size="sm"
                variant="outline"
            >
                {text.open}
            </Button>
        </SettingRow>
    );
}

export function PortalFailure({ onRetry, retrying }: { onRetry: () => void; retrying: boolean }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    return (
        <SettingRow label={copy.failed}>
            <Button
                aria-busy={retrying}
                data-setting-control=""
                disabled={retrying}
                onClick={onRetry}
                size="sm"
                type="button"
                variant="outline"
            >
                {paywall.tryAgain}
            </Button>
        </SettingRow>
    );
}

function GrantedSection() {
    const copy = useIntlayer("plan");
    return (
        <SettingsSection title={copy.pro}>
            <SettingRow label={copy.granted.badge}>
                <span className="text-app-body">{copy.granted.admin}</span>
            </SettingRow>
            <SettingRow label={copy.plan}>
                <span className="text-app-body">{copy.granted.state}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function UnbilledSection() {
    const copy = useIntlayer("plan");
    return (
        <SettingsSection title={copy.pro}>
            <SettingRow label={copy.unbilled.footer}>
                <span className="text-app-body">{copy.unbilled.off}</span>
            </SettingRow>
            <SettingRow label={copy.plan}>
                <span className="text-app-body">{copy.unbilled.value}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function LifetimeSection({ plan }: { plan: Held }) {
    const copy = useIntlayer("plan");
    const source = plan.store === "stripe" || isManagedStore(plan.store) ? plan.store : "other";
    return (
        <SettingsSection action={<span className="text-app-muted font-normal">{copy.active}</span>} title={copy.pro}>
            <SettingRow label={copy.names.lifetime}>
                <span className="text-app-body text-end">{copy.lifetime.purchase[source]}</span>
            </SettingRow>
            <SettingRow label={copy.plan}>
                <span className="text-app-body">{copy.names.lifetime}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function EndedSection({ onSeePlans }: { onSeePlans: () => void }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    return (
        <SettingsSection title={copy.pro}>
            <SettingRow label={copy.badge.ended}>
                <Button data-setting-control="" onClick={onSeePlans} size="sm" type="button" variant="outline">
                    {copy.seePlans}
                </Button>
            </SettingRow>
            <SettingRow label={copy.plan}>
                <span className="text-app-body">{paywall.compare.header.free}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function EndsSection({ plan }: { plan: Held }) {
    const copy = useIntlayer("plan");
    const { date } = useFormat();
    const portal = usePortal(undefined, { toast: false });
    const store = isManagedStore(plan.store) ? plan.store : null;
    const expires = plan.expiresAtMs === null ? null : date(plan.expiresAtMs);
    const title = plan.tier === "pro_banking" ? copy.proBanking : copy.pro;
    return (
        <SettingsSection title={title}>
            <SettingRow hint={copy.endsFooter} label={copy.badge.ends({ date: expires ?? "" })}>
                {plan.store === "stripe" ? (
                    <RecoveryStatus
                        failure={portal.recovery.failure}
                        onRetry={() => portal.mutate()}
                        provider="Stripe"
                    />
                ) : null}
                {plan.store === "stripe" ? (
                    <Button
                        aria-busy={portal.isPending}
                        data-setting-control=""
                        disabled={portal.isPending || portal.recovery.blocked}
                        onClick={() => portal.mutate()}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        <SwapText swapKey={portal.isPending}>{portal.isPending ? copy.opening : copy.keepPro}</SwapText>
                    </Button>
                ) : null}
            </SettingRow>
            {portal.isError && !isRecoveryError(portal.error) && portal.recovery.failure === null ? (
                <PortalFailure onRetry={() => portal.mutate()} retrying={portal.isPending} />
            ) : null}
            {plan.plan ? (
                <SettingRow label={copy.plan}>
                    <span className="text-app-body">{copy.names[plan.plan]}</span>
                </SettingRow>
            ) : null}
            {store ? <StoreRow store={store} /> : null}
        </SettingsSection>
    );
}

function TrialSection({
    cancelRef,
    onCancel,
    plan,
}: {
    cancelRef: RefObject<HTMLButtonElement | null>;
    onCancel: () => void;
    plan: Held;
}) {
    const copy = useIntlayer("plan");
    const store = isManagedStore(plan.store) ? plan.store : null;
    const left = plan.expiresAtMs === null ? 0 : daysUntil(plan.expiresAtMs);
    let trialEnds: ReactNode = copy.trialEnds.other({ count: left });
    if (left === 0) {
        trialEnds = copy.trialEnds.today;
    } else if (left === 1) {
        trialEnds = copy.trialEnds.one;
    }
    const title = plan.tier === "pro_banking" ? copy.proBanking : copy.pro;
    return (
        <SettingsSection title={title}>
            <SettingRow hint={copy.trialFooter} label={trialEnds}>
                {plan.store === "stripe" && plan.expiresAtMs !== null ? (
                    <Button
                        data-setting-control=""
                        onClick={onCancel}
                        ref={cancelRef}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {copy.cancelTrial}
                    </Button>
                ) : null}
            </SettingRow>
            {store ? <StoreRow store={store} /> : null}
            <SettingRow label={copy.plan}>
                <span className="text-app-body">{copy.names.trial}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function RenewsSection({ plan }: { plan: Held }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    const { date, money } = useFormat();
    const store = isManagedStore(plan.store) ? plan.store : null;
    const title = plan.tier === "pro_banking" ? copy.proBanking : copy.pro;
    let period: ReactNode = null;
    if (plan.plan === "monthly") {
        period = copy.perMonth;
    } else if (plan.plan === "annual") {
        period = copy.perYear;
    }
    let billedBy: ReactNode = copy.none;
    if (plan.store === "stripe") {
        billedBy = copy.store.stripe;
    } else if (store) {
        billedBy = copy.store[store].name;
    }
    const shownPrice = plan.price ? money(plan.price.amount, plan.price.currency) : null;
    return (
        <SettingsSection action={<span className="text-app-muted font-normal">{copy.active}</span>} title={title}>
            {store ? <StoreRow store={store} /> : null}
            {plan.plan ? (
                <SettingRow label={copy.plan}>
                    <span className="text-app-body">{copy.names[plan.plan]}</span>
                </SettingRow>
            ) : null}
            {shownPrice ? (
                <SettingRow label={copy.price}>
                    <span className="flex flex-wrap items-center justify-end gap-1">
                        <Figure>{shownPrice}</Figure>
                        {period ? <span className="text-app-label text-app-muted">{period}</span> : null}
                    </span>
                </SettingRow>
            ) : null}
            {plan.expiresAtMs === null ? null : (
                <SettingRow label={copy.nextCharge}>
                    <span className="text-app-body">{date(plan.expiresAtMs)}</span>
                </SettingRow>
            )}
            <SettingRow label={copy.billedBy}>
                <span className="text-app-body">{billedBy}</span>
            </SettingRow>
            {plan.tier === "pro_banking" ? (
                <SettingRow label={copy.bankSync.title}>
                    <span className="text-app-body">{paywall.compare.included}</span>
                </SettingRow>
            ) : null}
        </SettingsSection>
    );
}

export function Term({
    cancelRef,
    onCancel,
    onSeePlans,
    plan,
}: {
    cancelRef: RefObject<HTMLButtonElement | null>;
    onCancel: () => void;
    onSeePlans: () => void;
    plan: Held;
}) {
    if (plan.state === "granted") {
        return <GrantedSection />;
    }
    if (plan.state === "unbilled") {
        return <UnbilledSection />;
    }
    if (plan.state === "lifetime") {
        return <LifetimeSection plan={plan} />;
    }
    if (plan.state === "ended") {
        return <EndedSection onSeePlans={onSeePlans} />;
    }
    if (plan.state === "ends") {
        return <EndsSection plan={plan} />;
    }
    if (plan.state === "trial") {
        return <TrialSection cancelRef={cancelRef} onCancel={onCancel} plan={plan} />;
    }
    return <RenewsSection plan={plan} />;
}
