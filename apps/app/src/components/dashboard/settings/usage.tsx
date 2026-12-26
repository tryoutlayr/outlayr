import { REFERRAL_YEARLY_CAP } from "@outlayr/money/contract";
import { formatWait, projectLimit } from "@outlayr/money/limit-projection";
import { earnedThisYear } from "@outlayr/money/referrals";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import ori from "@/assets/ori.png?no-inline";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { StaleLine } from "@/components/ui/load-error";
import { Progress } from "@/components/ui/progress";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { limitsQuery, planQuery, referralsQuery } from "@/lib/account-state";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";

import { useMinute } from "./minute";
import { SectionHead, SettingRow, SettingsSection } from "./parts";
import { useFormat } from "./plan-parts";
import { planUsage } from "./plan-usage";
import { UsageDowngrade } from "./plan-usage-table";

const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5];

function CountValue({ children }: { children: ReactNode }) {
    return <span className="font-mono tabular-nums">{children}</span>;
}

function UsageLoading() {
    const copy = useIntlayer("dashboard-settings");
    return (
        <div className={PAGE}>
            <SectionHead title={copy.sections.usage} />
            <div className="border-app-rule flex flex-col gap-3 border-b pb-5">
                <div className="flex items-start justify-between gap-4">
                    <Skeleton className="h-8 w-64 max-w-[70%]" />
                    <Skeleton className="size-14 rounded-full" />
                </div>
                <div className="flex justify-between gap-4">
                    <Skeleton className="h-4 w-28" />
                    <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-1 w-full" />
                <Skeleton className="h-4 w-80 max-w-full" />
            </div>
            <div className="border-app-rule flex flex-col gap-2 border-b py-3">
                <div className="flex justify-between gap-4">
                    <Skeleton className="h-4 w-48" />
                    <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <div className="flex flex-col">
                {SKELETON_ROWS.map((row) => (
                    <div
                        className="border-app-rule flex min-h-11 items-center justify-between gap-4 border-b py-2 last:border-b-0"
                        key={row}
                    >
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="h-4 w-16" />
                    </div>
                ))}
            </div>
            <div className="border-app-rule flex flex-col gap-2 border-b py-3">
                <div className="flex justify-between gap-4">
                    <Skeleton className="h-5 w-32" />
                    <Skeleton className="h-4 w-20" />
                </div>
                <Skeleton className="h-4 w-72 max-w-full" />
            </div>
        </div>
    );
}

export function Usage() {
    const copy = useIntlayer("dashboard-settings");
    const planCopy = useIntlayer("plan");
    const inviteCopy = useIntlayer("dashboard-invite");
    const { usage: text, account, frame } = copy;
    const limitsResult = useQuery(limitsQuery);
    const referralsResult = useQuery(referralsQuery);
    const plan = useQuery(planQuery);
    const { ledger } = useDashboard();
    const now = useMinute(ledger.now);
    const { day } = useFormat();
    const [detailsOpen, setDetailsOpen] = useState(false);
    const limitsData = limitsResult.data;
    const referrals = referralsResult.data;
    const planState = plan.data?.state ?? null;
    let firstError: Error | null = null;
    if (limitsData === undefined && limitsResult.isError) {
        firstError = limitsResult.error;
    } else if (referrals === undefined && referralsResult.isError) {
        firstError = referralsResult.error;
    }
    const loading = limitsData === undefined || referrals === undefined;
    if (firstError !== null) {
        return (
            <div className={PAGE}>
                <SectionHead title={copy.sections.usage} />
                <SettingsSection title={text.yourLimits}>
                    <SettingRow label={text.loadFailed}>
                        <Button
                            aria-busy={limitsResult.isFetching || referralsResult.isFetching}
                            data-setting-control=""
                            disabled={limitsResult.isFetching || referralsResult.isFetching}
                            onClick={() => {
                                void limitsResult.refetch();
                                void referralsResult.refetch();
                            }}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {frame.retry}
                        </Button>
                    </SettingRow>
                </SettingsSection>
            </div>
        );
    }
    if (loading) {
        return <UsageLoading />;
    }
    if (limitsData === null) {
        return (
            <div className={PAGE}>
                <SectionHead title={copy.sections.usage} />
                <SettingsSection title={text.yourLimits}>
                    <SettingRow label={text.loadFailed}>
                        <Button
                            aria-busy={limitsResult.isFetching}
                            data-setting-control=""
                            disabled={limitsResult.isFetching}
                            onClick={() => {
                                void limitsResult.refetch();
                            }}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {frame.retry}
                        </Button>
                    </SettingRow>
                </SettingsSection>
            </div>
        );
    }
    const limits = limitsData;
    const captures = limits.pro ? null : projectLimit(limits.captures, now);
    const used = captures === null ? 0 : Math.max(0, captures.capacity - captures.left);
    const resetDate = captures?.fullAt == null ? null : day(captures.fullAt);
    const months = earnedThisYear(referrals?.friends ?? [], now);
    const counts = planUsage(ledger.books);
    const buckets = [
        { bucket: limits.receiptScan, label: text.receipts },
        { bucket: limits.voiceEntry, label: text.voice },
        { bucket: limits.enrichment, label: text.suggestions },
        ...(limits.csvImport ? [{ bucket: limits.csvImport, label: text.imports }] : []),
    ].filter(({ bucket }) => bucket.capacity > 0);
    const ledgerRows = [
        { label: planCopy.use.accounts, limit: FREE_LIMITS.accounts, value: counts.accounts },
        { label: planCopy.use.currencies, limit: FREE_LIMITS.currencies, value: counts.currencies },
        { label: planCopy.use.budgets, limit: FREE_LIMITS.budgets, value: counts.budgets },
        { label: planCopy.use.installmentApps, limit: FREE_LIMITS.installmentApps, value: counts.installmentApps },
        { label: planCopy.use.payoffPlans, limit: FREE_LIMITS.payoffPlans, value: counts.payoffPlans },
    ] satisfies readonly { label: ReactNode; limit: number; value: number }[];
    let staleError: Error | null = null;
    if (limitsResult.isError) {
        staleError = limitsResult.error;
    } else if (referralsResult.isError) {
        staleError = referralsResult.error;
    }
    return (
        <div className={PAGE}>
            <SectionHead
                action={<span className="text-app-muted font-normal">{limits.pro ? planCopy.pro : text.planFree}</span>}
                title={copy.sections.usage}
            />
            {staleError ? (
                <StaleLine
                    at={Math.max(limitsResult.dataUpdatedAt, referralsResult.dataUpdatedAt)}
                    error={staleError}
                    onRetry={() => {
                        void limitsResult.refetch();
                        void referralsResult.refetch();
                    }}
                    retrying={limitsResult.isFetching || referralsResult.isFetching}
                />
            ) : null}
            {planState === "ends" ? (
                <UsageDowngrade />
            ) : (
                <>
                    <section
                        aria-labelledby="usage-captures"
                        className="app-rise-in border-app-rule flex min-w-0 flex-col gap-2 border-b pb-5"
                        data-setting-field="usage.captures"
                    >
                        <div className="flex items-start justify-between gap-4">
                            <h2
                                className="text-app-figure min-w-0 flex-1 font-semibold tracking-tight"
                                id="usage-captures"
                            >
                                {captures === null
                                    ? text.capturesUnlimited
                                    : text.capturesLeftHeadline({ count: captures.left })}
                            </h2>
                            <img
                                alt=""
                                aria-hidden="true"
                                className="size-14 shrink-0 object-contain select-none sm:size-16"
                                height={64}
                                src={ori}
                                width={64}
                            />
                        </div>
                        {captures === null ? (
                            <p className="text-app-muted text-app-label">{text.capturesProShare}</p>
                        ) : (
                            <>
                                <div className="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                                    <span className="text-app-body font-medium">
                                        {text.usedOf({
                                            total: <span className="font-mono tabular-nums">{captures.capacity}</span>,
                                            used: <span className="font-mono tabular-nums">{used}</span>,
                                        })}
                                    </span>
                                    {resetDate ? (
                                        <span className="text-app-body font-medium">
                                            {text.resetsOn({ date: resetDate })}
                                        </span>
                                    ) : null}
                                </div>
                                <Progress
                                    aria-label={
                                        text.usedOf({
                                            total: String(captures.capacity),
                                            used: String(used),
                                        }).value
                                    }
                                    max={captures.capacity}
                                    value={used}
                                />
                                <p className="text-app-muted text-app-label">{text.capturesKinds}</p>
                            </>
                        )}
                    </section>
                    <div
                        className="app-rise-in border-app-rule flex min-w-0 flex-col gap-1 border-b py-3"
                        data-setting-field="usage.autoLog"
                    >
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                            <span className="text-app-body text-app-ink font-medium">{text.phoneAutoEntries}</span>
                            <span className="text-app-body font-mono whitespace-nowrap tabular-nums">
                                {limits.pro ? text.unlimited : text.autoLogCap({ count: FREE_AUTO_LOG })}
                            </span>
                        </div>
                        <p className="text-app-muted text-app-label">{text.phoneAutoHint}</p>
                    </div>
                    <section
                        aria-label={text.yourLimits.value}
                        className="flex min-w-0 flex-col"
                        data-setting-field="usage.limits"
                    >
                        <dl className="border-app-rule flex min-w-0 flex-col border-b">
                            {ledgerRows.map((row) => (
                                <div
                                    className="border-app-rule flex min-h-11 min-w-0 items-center justify-between gap-4 border-b py-2 last:border-b-0"
                                    key={row.label.value}
                                >
                                    <dt className="text-app-body min-w-0 font-medium wrap-anywhere">{row.label}</dt>
                                    <dd className="text-app-body ms-auto shrink-0 text-end whitespace-nowrap">
                                        {limits.pro ? (
                                            <CountValue>{row.value}</CountValue>
                                        ) : (
                                            <span>
                                                {account.of({
                                                    count: <CountValue>{row.value}</CountValue>,
                                                    total: <CountValue>{row.limit}</CountValue>,
                                                })}
                                            </span>
                                        )}
                                    </dd>
                                </div>
                            ))}
                            <div className="border-app-rule flex min-h-11 min-w-0 items-center justify-between gap-4 py-2 last:border-b-0">
                                <dt className="text-app-body min-w-0 font-medium wrap-anywhere">
                                    {planCopy.use.extraProfiles}
                                </dt>
                                <dd className="text-app-label ms-auto shrink-0 font-medium">{text.pro}</dd>
                            </div>
                        </dl>
                    </section>
                    <Collapsible onOpenChange={setDetailsOpen} open={detailsOpen}>
                        <div
                            className="app-rise-in border-app-rule flex min-w-0 flex-col gap-1.5 border-b py-3"
                            data-setting-field="usage.resets"
                        >
                            <div className="flex items-center justify-between gap-3">
                                <h2 className="text-app-title min-w-0 font-semibold wrap-anywhere">
                                    {text.hourlyRefills}
                                </h2>
                                <CollapsibleTrigger
                                    className="text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs text-app-label shrink-0 outline-none hover:underline focus-visible:ring-2"
                                    data-setting-control=""
                                    type="button"
                                >
                                    {detailsOpen ? text.hideDetails : text.viewDetails}
                                </CollapsibleTrigger>
                            </div>
                            <p className="text-app-muted text-app-label">
                                <span>{text.refillCapacity}</span>
                                <span aria-hidden="true"> · </span>
                                <span>
                                    {text.refillScans({ count: limits.receiptScan.capacity })}
                                    {", "}
                                    {text.refillVoice({ count: limits.voiceEntry.capacity })}
                                    {", "}
                                    {text.refillSuggestions({ count: limits.enrichment.capacity })}
                                    {limits.csvImport ? (
                                        <>
                                            {", "}
                                            {text.refillImports({ count: limits.csvImport.capacity })}
                                        </>
                                    ) : null}
                                </span>
                            </p>
                        </div>
                        <CollapsibleContent data-motion="dissolve" data-setting-field="usage.thisHour">
                            <div className="border-app-rule border-b py-3">
                                {buckets.length === 0 ? (
                                    <p className="text-app-body text-app-ink py-6 text-center font-medium">
                                        {text.noCaptures}
                                    </p>
                                ) : (
                                    <Table aria-label={text.thisHour.value} className="max-sm:text-app-label">
                                        <TableHeader>
                                            <TableRow className="hover:bg-transparent">
                                                <TableHead className="ps-0">{text.feature}</TableHead>
                                                <TableHead align="end" className="w-16 max-sm:w-14">
                                                    {text.left}
                                                </TableHead>
                                                <TableHead align="end" className="w-24 pe-0 max-sm:w-20">
                                                    {text.fullIn}
                                                </TableHead>
                                            </TableRow>
                                        </TableHeader>
                                        <TableBody>
                                            {buckets.map(({ bucket, label }) => {
                                                const projection = projectLimit(bucket, now);
                                                return (
                                                    <TableRow key={label.value}>
                                                        <TableCell className="ps-0 font-medium wrap-anywhere">
                                                            {label}
                                                        </TableCell>
                                                        <TableCell align="end">
                                                            <span className="font-mono tabular-nums">
                                                                {projection.left}
                                                            </span>
                                                        </TableCell>
                                                        <TableCell align="end" className="pe-0">
                                                            <span className="text-app-muted whitespace-nowrap">
                                                                {projection.fullAt === null
                                                                    ? text.full
                                                                    : formatWait(projection.fullAt - now)}
                                                            </span>
                                                        </TableCell>
                                                    </TableRow>
                                                );
                                            })}
                                        </TableBody>
                                    </Table>
                                )}
                                <p className="text-app-muted text-app-caption mt-3">{text.refillHint}</p>
                            </div>
                        </CollapsibleContent>
                    </Collapsible>
                    <div
                        className="app-rise-in border-app-rule flex min-w-0 flex-col gap-1 border-b py-3"
                        data-setting-field="usage.friends"
                    >
                        <div className="flex min-h-8 items-center justify-between gap-4">
                            <span className="text-app-body text-app-ink font-medium">{text.friends}</span>
                            <span className="text-app-body font-mono whitespace-nowrap tabular-nums">
                                {account.of({
                                    count: <CountValue>{months}</CountValue>,
                                    total: <CountValue>{REFERRAL_YEARLY_CAP}</CountValue>,
                                })}
                            </span>
                        </div>
                        <p className="text-app-muted text-app-label">{text.friendsHint}</p>
                    </div>
                    {months >= REFERRAL_YEARLY_CAP ? (
                        <SettingsSection title={copy.sections.invite}>
                            <SettingRow hint={inviteCopy.yearlyLimit} label={text.friends}>
                                <span className="text-app-body">
                                    {account.of({
                                        count: <CountValue>{months}</CountValue>,
                                        total: <CountValue>{REFERRAL_YEARLY_CAP}</CountValue>,
                                    })}
                                </span>
                            </SettingRow>
                        </SettingsSection>
                    ) : null}
                </>
            )}
        </div>
    );
}
