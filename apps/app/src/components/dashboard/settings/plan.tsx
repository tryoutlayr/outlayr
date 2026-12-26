import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { projectLimit } from "@outlayr/money/limit-projection";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useLoaderData, useMatch, useNavigate, useRouter, useSearch } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { BuyPanel } from "@/components/dashboard/paywall/buy-panel";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { StaleLine } from "@/components/ui/load-error";
import { RecoveryMessage, RecoveryStatus, useQueryRecovery, useRecovery } from "@/components/ui/recovery";
import { Skeleton } from "@/components/ui/skeleton";
import { SwapText } from "@/components/ui/swap-text";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { limitsQuery, planQuery } from "@/lib/account-state";
import {
    CHECKOUT_CONFIRMED,
    HELD_STATES,
    confirmCheckout,
    confirmationOptions,
    purchaseMutationKey,
    usePurchaseBusy,
} from "@/lib/billing";
import { convexClient } from "@/lib/convex";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import { useLedgerBooks } from "@/lib/ledger-db";
import type { PaywallTrigger } from "@/lib/paywall-trigger";
import { isRecoveryError } from "@/lib/recovery";
import { cn } from "@/lib/utils";

import { ConfirmCancel } from "./confirm-cancel";
import { useMinute } from "./minute";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { STORE_URL, Figure, isManagedStore, useFormat, usePortal } from "./plan-parts";
import type { Held } from "./plan-parts";
import { PortalFailure, Term } from "./plan-term";
import { planUsage } from "./plan-usage";
import { UsageTable } from "./plan-usage-table";
import { bankSyncVisible, cancelVisible, paymentsVisible } from "./plan-visibility";
import { SETTING_FIELD_IDS } from "./registry";

const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

function CountValue({ children }: { children: ReactNode }) {
    return <span className="font-mono font-medium tabular-nums">{children}</span>;
}

function UsageLink() {
    const { sections } = useIntlayer("dashboard-settings");
    return (
        <Link
            className="text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs text-app-label font-medium outline-none hover:underline focus-visible:ring-2"
            data-setting-control=""
            to="/settings/usage"
        >
            {sections.usage}
        </Link>
    );
}

function FreeUsage() {
    const copy = useIntlayer("plan");
    const settings = useIntlayer("dashboard-settings");
    const counts = planUsage(useLedgerBooks());
    const { ledger } = useDashboard();
    const now = useMinute(ledger.now);
    const limitsResult = useQuery(limitsQuery);
    const limits = limitsResult.data;
    const captures = limits && !limits.pro ? projectLimit(limits.captures, now) : null;
    const used = captures === null ? null : Math.max(0, captures.capacity - captures.left);
    let capturesValue: ReactNode;
    if (limits === undefined) {
        capturesValue = limitsResult.isError ? (
            <span className="text-app-muted text-app-label">{settings.usage.loadFailed}</span>
        ) : (
            <Skeleton className="h-4 w-16" />
        );
    } else if (limits === null) {
        capturesValue = <span className="text-app-muted text-app-label">{settings.usage.loadFailed}</span>;
    } else if (used === null) {
        capturesValue = <span className="text-app-body">{settings.usage.unlimited}</span>;
    } else {
        capturesValue = (
            <span className="text-app-body">
                {settings.account.of({
                    count: <CountValue>{used}</CountValue>,
                    total: <CountValue>{captures?.capacity ?? FREE_LIMITS.captures}</CountValue>,
                })}
            </span>
        );
    }
    const ledgerRows = [
        { label: copy.use.accounts, limit: FREE_LIMITS.accounts, value: counts.accounts },
        { label: copy.use.currencies, limit: FREE_LIMITS.currencies, value: counts.currencies },
        { label: copy.use.budgets, limit: FREE_LIMITS.budgets, value: counts.budgets },
        { label: copy.use.installmentApps, limit: FREE_LIMITS.installmentApps, value: counts.installmentApps },
        { label: copy.use.payoffPlans, limit: FREE_LIMITS.payoffPlans, value: counts.payoffPlans },
    ] satisfies readonly { label: ReactNode; limit: number; value: number }[];
    return (
        <SettingsSection action={<UsageLink />} field={SETTING_FIELD_IDS.planUsage} title={copy.freeUsage}>
            {ledgerRows.map((row) => (
                <SettingRow key={row.label.value} label={row.label}>
                    <span className="text-app-body">
                        {settings.account.of({
                            count: <CountValue>{row.value}</CountValue>,
                            total: <CountValue>{row.limit}</CountValue>,
                        })}
                    </span>
                </SettingRow>
            ))}
            <SettingRow label={copy.use.extraProfiles}>
                <span className="text-app-label font-medium">{settings.usage.pro}</span>
            </SettingRow>
            <SettingRow label={copy.use.autoLog}>
                <span className="text-app-body font-mono tabular-nums">
                    {settings.usage.autoLogCap({ count: FREE_AUTO_LOG })}
                </span>
            </SettingRow>
            <SettingRow label={copy.use.captures}>{capturesValue}</SettingRow>
        </SettingsSection>
    );
}

function PersonalUsage() {
    const copy = useIntlayer("plan");
    const settings = useIntlayer("dashboard-settings");
    const counts = planUsage(useLedgerBooks());
    return (
        <SettingsSection action={<UsageLink />} field={SETTING_FIELD_IDS.planUsage} title={copy.use.personal}>
            <SettingRow label={copy.use.accounts}>
                <CountValue>{counts.accounts}</CountValue>
            </SettingRow>
            <SettingRow label={copy.use.budgets}>
                <CountValue>{counts.budgets}</CountValue>
            </SettingRow>
            <SettingRow label={copy.use.captures}>
                <span className="text-app-body">{settings.usage.unlimited}</span>
            </SettingRow>
        </SettingsSection>
    );
}

function RestoreNowButton({ label, onRestored }: { label?: ReactNode; onRestored?: () => void }) {
    const copy = useIntlayer("plan");
    const client = useQueryClient();
    const recovery = useRecovery();
    const purchaseBusy = usePurchaseBusy();
    const restore = useMutation({
        mutationKey: purchaseMutationKey,
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            if (!recovery.fail(error)) {
                toast.error(copy.failed.value);
            }
        },
        onMutate: () => recovery.clear(),
        onSuccess: async (answer) => {
            if (answer === "restored") {
                toast.success(copy.restored.value);
                await Promise.all([
                    client.invalidateQueries({ queryKey: planQuery.queryKey }),
                    client.invalidateQueries({ queryKey: limitsQuery.queryKey }),
                ]);
                onRestored?.();
                return;
            }
            if (answer === "failed") {
                toast.error(copy.failed.value);
            } else {
                toast(copy.noPurchases.value);
            }
        },
    });
    return (
        <>
            <Button
                aria-busy={restore.isPending}
                data-setting-control=""
                disabled={purchaseBusy || restore.isPending || recovery.blocked}
                onClick={() => restore.mutate()}
                size="sm"
                type="button"
                variant="outline"
            >
                <SwapText swapKey={restore.isPending}>
                    {restore.isPending ? copy.restoring : (label ?? copy.restore)}
                </SwapText>
            </Button>
            <RecoveryStatus
                failure={recovery.failure}
                onRetry={purchaseBusy ? undefined : () => restore.mutate()}
                provider="billing"
            />
        </>
    );
}

function Payments({ plan }: { plan: Held }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    const { date, money } = useFormat();
    const client = useQueryClient();
    const [restoreOutcome, setRestoreOutcome] = useState<"failed" | "nothing" | null>(null);
    const restoreRecovery = useRecovery();
    const restore = useMutation({
        mutationFn: () => convexClient().action(api.billing.restore, {}),
        onError: (error) => {
            if (restoreRecovery.fail(error)) {
                return;
            }
            setRestoreOutcome("failed");
            toast.error(copy.failed.value);
        },
        onMutate: () => restoreRecovery.clear(),
        onSuccess: async (answer) => {
            if (answer === "failed") {
                setRestoreOutcome("failed");
                toast.error(copy.failed.value);
                return;
            }
            if (answer === "nothing") {
                setRestoreOutcome("nothing");
                toast(copy.noPurchases.value);
                return;
            }
            setRestoreOutcome(null);
            toast.success(copy.restored.value);
            await Promise.all([
                client.invalidateQueries({ queryKey: planQuery.queryKey }),
                client.invalidateQueries({ queryKey: limitsQuery.queryKey }),
            ]);
        },
    });
    const restoring = restore.isPending;
    const restorable = plan.state === "renews" || plan.state === "trial";
    const startRestore = () => {
        setRestoreOutcome(null);
        restore.mutate();
    };
    let restoreMessage: ReactNode = null;
    if (restoreOutcome === "nothing") {
        restoreMessage = copy.noPurchases;
    } else if (restoreOutcome === "failed") {
        restoreMessage = paywall.restoreFailed;
    }
    const restoreBlocked = restoring || restoreRecovery.blocked;
    return (
        <SettingsSection field={SETTING_FIELD_IDS.planPayments} title={copy.payments}>
            {plan.payments.length === 0 ? (
                <div className="flex flex-col items-center gap-3 py-6 text-center">
                    <p className="text-app-body text-app-ink font-medium">{copy.noPayments}</p>
                    <span className="flex flex-wrap items-center justify-center gap-2">
                        <button
                            className="text-app-label text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs font-medium outline-none hover:underline focus-visible:ring-2 disabled:pointer-events-none disabled:opacity-50"
                            data-setting-control=""
                            data-setting-field={SETTING_FIELD_IDS.planRestore}
                            disabled={restoreBlocked}
                            onClick={startRestore}
                            type="button"
                        >
                            {restoring ? copy.restoring : paywall.restore}
                        </button>
                        <RecoveryStatus failure={restoreRecovery.failure} onRetry={startRestore} provider="billing" />
                    </span>
                    {restoreMessage ? (
                        <output className="text-app-label text-destructive block">{restoreMessage}</output>
                    ) : null}
                </div>
            ) : (
                <>
                    <Table aria-label={copy.payments.value} className="max-sm:text-app-label">
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="ps-0">{copy.paymentDate}</TableHead>
                                <TableHead align="end" className="pe-0">
                                    {copy.paymentAmount}
                                </TableHead>
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {plan.payments.map((payment) => (
                                <TableRow key={payment.atMs}>
                                    <TableCell className="ps-0 whitespace-nowrap">{date(payment.atMs)}</TableCell>
                                    <TableCell align="end" className="pe-0">
                                        <Figure>{money(payment.amount, payment.currency)}</Figure>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                    {restorable ? (
                        <div className="border-app-rule flex flex-wrap items-center gap-3 border-t py-3">
                            <span className="text-app-muted text-app-label mr-auto">{copy.lostAccess}</span>
                            <span
                                className="flex flex-wrap items-center gap-2"
                                data-setting-field={SETTING_FIELD_IDS.planRestore}
                            >
                                <Button
                                    aria-busy={restoring}
                                    data-setting-control=""
                                    disabled={restoreBlocked}
                                    onClick={startRestore}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {restoring ? copy.restoring : copy.restore}
                                </Button>
                                <RecoveryStatus
                                    failure={restoreRecovery.failure}
                                    onRetry={startRestore}
                                    provider="billing"
                                />
                            </span>
                        </div>
                    ) : null}
                    {restoreMessage ? (
                        <output className="text-app-label text-destructive block py-2">{restoreMessage}</output>
                    ) : null}
                </>
            )}
        </SettingsSection>
    );
}

function BankSyncAddOn({ addOn }: { addOn: NonNullable<Held["addOn"]> }) {
    const copy = useIntlayer("plan");
    const { date, money } = useFormat();
    const portal = usePortal(undefined, { toast: false });
    const store = isManagedStore(addOn.store) ? addOn.store : null;
    const expires = addOn.expiresAtMs === null ? null : date(addOn.expiresAtMs);
    const ending = addOn.state === "ends" || addOn.state === "ended";
    let billedBy: ReactNode = copy.none;
    if (store) {
        billedBy = copy.store[store].name;
    } else if (addOn.store === "stripe") {
        billedBy = copy.store.stripe;
    }
    return (
        <SettingsSection
            action={
                store ? (
                    <Button
                        data-setting-control=""
                        render={
                            <a
                                aria-label={copy.store[store].open.value}
                                href={STORE_URL[store]}
                                rel="noopener"
                                target="_blank"
                            />
                        }
                        size="sm"
                        variant="outline"
                    >
                        {copy.store[store].open}
                    </Button>
                ) : (
                    <span className="flex flex-wrap items-center justify-end gap-2">
                        <RecoveryStatus
                            failure={portal.recovery.failure}
                            onRetry={() => portal.mutate()}
                            provider="Stripe"
                        />
                        <Button
                            aria-busy={portal.isPending}
                            data-setting-control=""
                            disabled={portal.isPending || portal.recovery.blocked}
                            onClick={() => portal.mutate()}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            <SwapText swapKey={portal.isPending}>
                                {portal.isPending ? copy.opening : copy.manageBilling}
                            </SwapText>
                        </Button>
                    </span>
                )
            }
            field={SETTING_FIELD_IDS.planBankSync}
            title={copy.bankSync.title}
        >
            <SettingRow label={copy.price}>
                <Figure>{addOn.price ? money(addOn.price.amount, addOn.price.currency) : copy.none}</Figure>
            </SettingRow>
            {expires ? (
                <SettingRow label={ending ? copy.ends : copy.renews}>
                    <span className="text-app-body">{expires}</span>
                </SettingRow>
            ) : null}
            <SettingRow label={copy.billedBy}>
                <span className="text-app-body">{billedBy}</span>
            </SettingRow>
            {portal.isError && !isRecoveryError(portal.error) && portal.recovery.failure === null ? (
                <PortalFailure onRetry={() => portal.mutate()} retrying={portal.isPending} />
            ) : null}
        </SettingsSection>
    );
}

function BankSyncSection({ plan }: { plan: Held }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    const { country } = useLoaderData({ from: "__root__" });
    const portal = usePortal({ country }, { toast: false });
    const heldAddOn = plan.addOn !== null && HELD_STATES.has(plan.addOn.state) ? plan.addOn : null;
    if (heldAddOn !== null) {
        return <BankSyncAddOn addOn={heldAddOn} />;
    }
    if (plan.state === "lifetime") {
        return null;
    }
    if (plan.tier !== "pro" || plan.state === "granted" || plan.state === "unbilled" || plan.state === "ended") {
        return null;
    }
    if (isManagedStore(plan.store)) {
        return (
            <SettingsSection field={SETTING_FIELD_IDS.planBankSync} title={copy.bankSync.title}>
                <SettingRow label={copy.bankSync.storeSwitch}>
                    <Button
                        data-setting-control=""
                        render={
                            <a
                                aria-label={copy.store[plan.store].open.value}
                                href={STORE_URL[plan.store]}
                                rel="noopener"
                                target="_blank"
                            />
                        }
                        size="sm"
                        variant="outline"
                    >
                        {copy.store[plan.store].open}
                    </Button>
                </SettingRow>
            </SettingsSection>
        );
    }
    return (
        <SettingsSection field={SETTING_FIELD_IDS.planBankSync} title={copy.bankSync.title}>
            <SettingRow hint={copy.bankSync.addBody} label={copy.bankSync.add}>
                <RecoveryStatus failure={portal.recovery.failure} onRetry={() => portal.mutate()} provider="Stripe" />
                <Button
                    aria-busy={portal.isPending}
                    data-setting-control=""
                    disabled={portal.isPending || portal.recovery.blocked}
                    onClick={() => portal.mutate()}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    <SwapText swapKey={portal.isPending}>
                        {portal.isPending ? copy.opening : paywall.ctaSwitch}
                    </SwapText>
                </Button>
            </SettingRow>
            {portal.isError && !isRecoveryError(portal.error) && portal.recovery.failure === null ? (
                <PortalFailure onRetry={() => portal.mutate()} retrying={portal.isPending} />
            ) : null}
        </SettingsSection>
    );
}

function PlanLoading({ reason }: { reason?: PaywallTrigger }) {
    const settings = useIntlayer("dashboard-settings");
    const copy = useIntlayer("plan");
    return (
        <div className={PAGE}>
            <SectionHead title={settings.sections.plan} />
            {reason === undefined ? (
                <SettingsSection title={copy.pro}>
                    {SKELETON_ROWS.map((row) => (
                        <div
                            className="border-app-rule flex min-h-11 items-center gap-4 border-b py-2 last:border-b-0"
                            key={row}
                        >
                            <Skeleton className="h-4 w-28" />
                            <Skeleton className="ms-auto h-4 w-20" />
                        </div>
                    ))}
                </SettingsSection>
            ) : (
                <BuyPanel loading />
            )}
        </div>
    );
}

function PlanFailure({ error, onRetry, retrying }: { error: Error | null; onRetry: () => void; retrying: boolean }) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    const settings = useIntlayer("dashboard-settings");
    const recovery = useQueryRecovery(error);
    return (
        <div className={PAGE}>
            <SectionHead title={settings.sections.plan} />
            <SettingsSection title={paywall.yourPlan}>
                <SettingRow
                    label={
                        recovery.failure ? (
                            <span className="text-app-muted">
                                <RecoveryMessage failure={recovery.failure} provider="billing" />
                            </span>
                        ) : (
                            copy.couldNotLoad
                        )
                    }
                >
                    <Button
                        aria-busy={retrying}
                        data-setting-control=""
                        disabled={retrying || recovery.limited}
                        onClick={onRetry}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {retrying ? copy.loadingPlan : settings.frame.retry}
                    </Button>
                </SettingRow>
            </SettingsSection>
            <SettingsSection title={copy.payments}>
                <SettingRow label={copy.billingHistory}>
                    <span className="text-app-body text-app-muted">{copy.unavailable}</span>
                </SettingRow>
            </SettingsSection>
        </div>
    );
}

function NoticeLabel({ text }: { text: ReactNode }) {
    return (
        <span className="flex min-w-0 items-start gap-2">
            <HugeiconsIcon className="text-app-warn mt-0.5 size-4 shrink-0" icon={AlertCircleIcon} />
            <span className="min-w-0">{text}</span>
        </span>
    );
}

function EndedOffer({ onRestored, reason }: { onRestored: () => void; reason?: PaywallTrigger }) {
    if (reason === undefined || reason === "unknown") {
        return <BuyPanel onRestored={onRestored} />;
    }
    return (
        <div className="grid min-w-0 items-start gap-6 @3xl:grid-cols-[minmax(240px,0.75fr)_minmax(0,1.5fr)] @3xl:gap-8">
            <div className="min-w-0">
                <UsageTable reason={reason} />
            </div>
            <BuyPanel onRestored={onRestored} />
        </div>
    );
}

function HeldPlan({
    checkout,
    clearCheckout,
    held,
    personal,
    reason,
    stale,
}: {
    checkout: ReactNode;
    clearCheckout: () => void;
    held: Held;
    personal: boolean;
    reason?: PaywallTrigger;
    stale: { at: number; error: Error; onRetry: () => void; retrying: boolean } | null;
}) {
    const copy = useIntlayer("plan");
    const paywall = useIntlayer("paywall");
    const settings = useIntlayer("dashboard-settings");
    const { date, money } = useFormat();
    const [confirming, setConfirming] = useState(false);
    const [showOffer, setShowOffer] = useState(false);
    const cancelRef = useRef<HTMLButtonElement>(null);
    const headPortal = usePortal(undefined, { toast: false });
    let headerAction: ReactNode;
    if (held.state === "renews" && held.store === "stripe") {
        headerAction = (
            <span
                className="flex flex-wrap items-center justify-end gap-2"
                data-setting-field={SETTING_FIELD_IDS.planBilling}
            >
                <RecoveryStatus
                    failure={headPortal.recovery.failure}
                    onRetry={() => headPortal.mutate()}
                    provider="Stripe"
                />
                <Button
                    aria-busy={headPortal.isPending}
                    className="max-sm:h-11"
                    data-setting-control=""
                    disabled={headPortal.isPending || headPortal.recovery.blocked}
                    onClick={() => headPortal.mutate()}
                    size="sm"
                    type="button"
                >
                    <SwapText swapKey={headPortal.isPending}>
                        {headPortal.isPending ? copy.opening : copy.manageBilling}
                    </SwapText>
                </Button>
            </span>
        );
    }
    const showBankSync = bankSyncVisible(held);
    const showPayments = paymentsVisible(held);
    const showCancel = cancelVisible(held);
    const offersOnEnded = held.state === "ended" && (showOffer || reason !== undefined);
    const endedOffer = offersOnEnded ? (
        <EndedOffer onRestored={clearCheckout} reason={personal ? reason : undefined} />
    ) : null;
    let cancelExpires: number | null = null;
    if (held.state === "ends" || held.state === "trial" || held.state === "renews") {
        cancelExpires = held.expiresAtMs;
    }
    return (
        <div className={PAGE}>
            <SectionHead action={headerAction} title={settings.sections.plan} />
            {stale ? (
                <StaleLine
                    at={stale.at}
                    error={stale.error}
                    onRetry={stale.onRetry}
                    provider="billing"
                    retrying={stale.retrying}
                />
            ) : null}
            {checkout}
            {headPortal.isError && !isRecoveryError(headPortal.error) && headPortal.recovery.failure === null ? (
                <SettingRow label={<NoticeLabel text={copy.failed} />}>
                    <Button
                        aria-busy={headPortal.isPending}
                        data-setting-control=""
                        disabled={headPortal.isPending}
                        onClick={() => headPortal.mutate()}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {paywall.tryAgain}
                    </Button>
                </SettingRow>
            ) : null}
            <Term
                cancelRef={cancelRef}
                onCancel={() => setConfirming(true)}
                onSeePlans={() => setShowOffer(true)}
                plan={held}
            />
            {showBankSync || showPayments ? (
                <div
                    className={cn(
                        "grid min-w-0 items-start gap-6",
                        showBankSync && showPayments && "@3xl:grid-cols-2 @3xl:gap-8"
                    )}
                >
                    {showBankSync ? <BankSyncSection plan={held} /> : null}
                    {showPayments ? <Payments plan={held} /> : null}
                </div>
            ) : null}
            {personal ? <PersonalUsage /> : null}
            {showCancel && held.expiresAtMs !== null ? (
                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                    {held.price ? (
                        <span className="text-app-muted text-app-label mr-auto">
                            {copy.renewsFor({
                                date: <span>{date(held.expiresAtMs)}</span>,
                                price: (
                                    <span className="font-mono tabular-nums">
                                        {money(held.price.amount, held.price.currency)}
                                    </span>
                                ),
                            })}
                        </span>
                    ) : null}
                    <span data-setting-field={SETTING_FIELD_IDS.planCancel}>
                        <Button
                            className="text-app-ink h-auto px-0 font-medium underline-offset-4 hover:bg-transparent hover:underline"
                            data-setting-control=""
                            onClick={() => setConfirming(true)}
                            ref={cancelRef}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {copy.cancelSubscription}
                        </Button>
                    </span>
                </div>
            ) : null}
            {endedOffer}
            <ConfirmCancel
                expiresAtMs={cancelExpires}
                finalFocus={() => cancelRef.current}
                onClose={() => setConfirming(false)}
                open={confirming}
            />
        </div>
    );
}

export function Plan() {
    const { reason } = useSearch({ from: "/_account/_app/settings/plan" });
    const checkout = usePlanCheckout();
    const plan = useQuery({ ...planQuery, refetchOnMount: "always" });
    const limitsResult = useQuery(limitsQuery);
    const loaded = useMatch({ from: "/_account/_app", select: (match) => match.loaderData, shouldThrow: false });
    const personal = (loaded?.profileId ?? null) === null;
    const planData = plan.data;
    const limits = limitsResult.data;
    const retry = () => {
        void plan.refetch();
        void limitsResult.refetch();
    };
    const retrying = plan.isFetching || limitsResult.isFetching;
    if (planData === undefined) {
        if (plan.isError) {
            return <PlanFailure error={plan.error ?? limitsResult.error} onRetry={retry} retrying={retrying} />;
        }
        return <PlanLoading reason={reason} />;
    }
    if (planData === null) {
        if (limits === undefined || limits === null) {
            if (limits === null) {
                return <PlanFailure error={plan.error ?? limitsResult.error} onRetry={retry} retrying={retrying} />;
            }
            return <PlanLoading reason={reason} />;
        }
        if (limits.pro) {
            return <PlanFailure error={plan.error ?? limitsResult.error} onRetry={retry} retrying={retrying} />;
        }
        return <FreePlan checkout={checkout} personal={personal} reason={reason} />;
    }
    if (planData.state === "none") {
        if (limits === undefined) {
            if (limitsResult.isError) {
                return <PlanFailure error={plan.error ?? limitsResult.error} onRetry={retry} retrying={retrying} />;
            }
            return <PlanLoading reason={reason} />;
        }
        if (limits === null) {
            return <PlanFailure error={plan.error ?? limitsResult.error} onRetry={retry} retrying={retrying} />;
        }
        if (!limits.pro) {
            return <FreePlan checkout={checkout} personal={personal} reason={reason} />;
        }
    }
    let staleError: Error | null = null;
    if (plan.isError) {
        staleError = plan.error;
    } else if (limitsResult.isError) {
        staleError = limitsResult.error;
    }
    const stale = staleError
        ? {
              at: Math.max(plan.dataUpdatedAt, limitsResult.dataUpdatedAt),
              error: staleError,
              onRetry: retry,
              retrying,
          }
        : null;
    return (
        <HeldPlan
            checkout={checkout.status}
            clearCheckout={checkout.clear}
            held={planData}
            personal={personal}
            reason={reason}
            stale={stale}
        />
    );
}

function CheckoutStatus({
    confirm,
    checkout,
    onRestored,
    planLoaded,
}: {
    confirm: {
        data: "unlocked" | "unpaid" | "unconfirmed" | undefined;
        error: Error | null;
        isError: boolean;
        isFetching: boolean;
        isPending: boolean;
        refetch: () => void;
    };
    checkout: string | undefined;
    onRestored?: () => void;
    planLoaded: boolean;
}) {
    const paywall = useIntlayer("paywall");
    const recovery = useQueryRecovery(confirm.error);
    const purchaseBusy = usePurchaseBusy();
    if (checkout === undefined) {
        return null;
    }
    if (checkout === CHECKOUT_CONFIRMED) {
        return (
            <SettingsSection title={paywall.checkoutTitle}>
                <SettingRow label={<NoticeLabel text={paywall.didNotUnlock} />}>
                    <RestoreNowButton onRestored={onRestored} />
                </SettingRow>
            </SettingsSection>
        );
    }
    if (confirm.isPending) {
        return (
            <SettingsSection title={paywall.checkoutTitle}>
                <SettingRow hint={paywall.checkoutPending} label={paywall.proName}>
                    <span className="text-app-muted text-app-label">{paywall.pendingLabel}</span>
                </SettingRow>
            </SettingsSection>
        );
    }
    if (confirm.data === "unpaid") {
        return (
            <SettingsSection title={paywall.checkoutTitle}>
                <SettingRow label={<NoticeLabel text={paywall.failed.title} />}>
                    <RestoreNowButton onRestored={onRestored} />
                </SettingRow>
            </SettingsSection>
        );
    }
    if (confirm.isError || confirm.data === "unconfirmed" || (confirm.data === "unlocked" && !planLoaded)) {
        return (
            <SettingsSection title={paywall.checkoutTitle}>
                <SettingRow
                    hint={
                        recovery.failure ? <RecoveryMessage failure={recovery.failure} provider="billing" /> : undefined
                    }
                    label={<NoticeLabel text={paywall.notConfirmed} />}
                >
                    <Button
                        aria-busy={confirm.isFetching}
                        data-setting-control=""
                        disabled={purchaseBusy || confirm.isFetching || recovery.limited}
                        onClick={confirm.refetch}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        {paywall.tryAgain}
                    </Button>
                </SettingRow>
            </SettingsSection>
        );
    }
    return null;
}

/** Checkout from this page returns here with its session, so the page confirms it in place. */
function usePlanCheckout() {
    const { checkout } = useSearch({ from: "/_account/_app", select: (search) => ({ checkout: search.checkout }) });
    const client = useQueryClient();
    const navigate = useNavigate();
    const router = useRouter();
    const plan = useQuery(planQuery);
    // Confirming is async, so the reader may have left this page or started another checkout by the time it answers.
    const dropCheckout = async () => {
        const { pathname, search } = router.state.location;
        if (checkout === undefined || pathname !== "/settings/plan" || search.checkout !== checkout) {
            return;
        }
        await navigate({ replace: true, search: ({ checkout: _checkout, ...rest }) => rest, to: "." });
    };
    const confirm = useQuery({
        enabled: checkout !== undefined && checkout !== CHECKOUT_CONFIRMED,
        queryFn: async () => {
            const answer = await confirmCheckout(checkout ?? "");
            if (answer === "unlocked") {
                await Promise.all([
                    client.invalidateQueries({ queryKey: planQuery.queryKey }),
                    client.invalidateQueries({ queryKey: limitsQuery.queryKey }),
                ]);
                await dropCheckout();
            }
            return answer;
        },
        queryKey: ["billing", "confirm", checkout, "settings"],
        ...confirmationOptions,
    });
    return {
        clear: () => {
            void dropCheckout();
        },
        confirming:
            checkout !== undefined && checkout !== CHECKOUT_CONFIRMED && (confirm.isPending || confirm.isFetching),
        status: (
            <CheckoutStatus
                checkout={checkout}
                confirm={confirm}
                onRestored={() => {
                    void dropCheckout();
                }}
                planLoaded={plan.data != null}
            />
        ),
    };
}

interface PlanCheckout {
    clear: () => void;
    confirming: boolean;
    status: ReactNode;
}

function FreePlan({
    checkout,
    personal,
    reason,
}: {
    checkout: PlanCheckout;
    personal: boolean;
    reason?: PaywallTrigger;
}) {
    const settings = useIntlayer("dashboard-settings");
    let left: ReactNode = null;
    if (personal && reason === undefined) {
        left = <FreeUsage />;
    } else if (personal && reason !== undefined && reason !== "unknown") {
        left = <UsageTable reason={reason} />;
    }
    const offer = (
        <div className="min-w-0">
            <BuyPanel confirming={checkout.confirming} onRestored={checkout.clear} />
        </div>
    );
    const leftOrder = reason === undefined ? "order-2 @3xl:order-1" : "";
    const offerOrder = reason === undefined ? "order-1 @3xl:order-2" : "";
    return (
        <div className={PAGE}>
            <SectionHead
                action={<span className="text-app-muted font-normal">{settings.usage.free}</span>}
                title={settings.sections.plan}
            />
            {checkout.status}
            {left === null ? (
                offer
            ) : (
                <div className="grid min-w-0 items-start gap-6 @3xl:grid-cols-[minmax(240px,0.75fr)_minmax(0,1.5fr)] @3xl:gap-8">
                    <div className={cn("flex min-w-0 flex-col gap-6", leftOrder)}>{left}</div>
                    <div className={offerOrder}>{offer}</div>
                </div>
            )}
        </div>
    );
}
