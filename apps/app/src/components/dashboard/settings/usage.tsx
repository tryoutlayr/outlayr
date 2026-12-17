import { REFERRAL_YEARLY_CAP } from "@outlayr/money/contract";
import { formatWait, projectLimit } from "@outlayr/money/limit-projection";
import { earnedThisYear } from "@outlayr/money/referrals";
import { useQuery } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { StaleLine } from "@/components/ui/load-error";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { limitsQuery, planQuery, referralsQuery } from "@/lib/account-state";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import { cn } from "@/lib/utils";

import { currentMinute, subscribeMinute } from "./minute";
import { SectionHead, SettingRow, SettingsSection, StatStrip } from "./parts";
import { UsageDowngrade } from "./plan-usage-table";

const DAY_MS = 86_400_000;
const PAGE = "flex min-w-0 flex-col gap-6 pb-8 max-sm:gap-5";
const SKELETON_ROWS = [0, 1, 2, 3];

const useMinute = (seed: number) =>
    useSyncExternalStore(
        subscribeMinute,
        () => Math.max(seed, currentMinute()),
        () => seed
    );

function MutedCount({ children }: { children: ReactNode }) {
    return <span className="font-mono tabular-nums">{children}</span>;
}

export function Usage() {
    const copy = useIntlayer("dashboard-settings");
    const inviteCopy = useIntlayer("dashboard-invite");
    const { usage: text, account, frame } = copy;
    const limitsResult = useQuery(limitsQuery);
    const referralsResult = useQuery(referralsQuery);
    const plan = useQuery(planQuery);
    const { ledger } = useDashboard();
    const now = useMinute(ledger.now);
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
                <SettingsSection title={text.thisHour}>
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
        return (
            <div className={PAGE}>
                <SectionHead title={copy.sections.usage} />
                <div className="border-app-rule grid grid-cols-2 border-b sm:grid-cols-4">
                    {SKELETON_ROWS.map((item) => (
                        <div className="flex min-h-[92px] flex-col gap-2 px-4 py-3 first:pl-0" key={item}>
                            <Skeleton className="h-3 w-20" />
                            <Skeleton className="h-6 w-24" />
                            <Skeleton className="h-3 w-16" />
                        </div>
                    ))}
                </div>
                <SettingsSection title={text.thisHour}>
                    <div className="flex flex-col gap-3 py-3">
                        {SKELETON_ROWS.map((row) => (
                            <div className="flex items-center gap-6" key={row}>
                                <Skeleton className="h-4 flex-1" />
                                <Skeleton className="h-4 w-16" />
                            </div>
                        ))}
                    </div>
                </SettingsSection>
                <SettingsSection title={text.yourLimits}>
                    <div className="flex flex-col gap-3 py-3">
                        {SKELETON_ROWS.map((row) => (
                            <div className="flex items-center gap-6" key={row}>
                                <Skeleton className="h-4 flex-1" />
                                <Skeleton className="h-4 w-10" />
                                <Skeleton className="h-4 w-16" />
                            </div>
                        ))}
                    </div>
                </SettingsSection>
            </div>
        );
    }
    if (limitsData === null) {
        return (
            <div className={PAGE}>
                <SectionHead title={copy.sections.usage} />
                <SettingsSection title={text.thisHour}>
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
    const months = earnedThisYear(referrals?.friends ?? [], now);
    const buckets = [
        { bucket: limits.receiptScan, label: text.receipts },
        { bucket: limits.voiceEntry, label: text.voice },
        { bucket: limits.enrichment, label: text.suggestions },
        ...(limits.csvImport ? [{ bucket: limits.csvImport, label: text.imports }] : []),
    ].filter(({ bucket }) => bucket.capacity > 0);
    const captureValue =
        captures === null
            ? text.unlimited
            : account.of({
                  count: <MutedCount>{captures.left}</MutedCount>,
                  total: <MutedCount>{captures.capacity}</MutedCount>,
              });
    let refillValue: ReactNode = text.noRefill;
    if (captures !== null) {
        refillValue =
            captures.fullAt === null
                ? text.full
                : text.inDays({
                      count: (
                          <span className="font-mono tabular-nums">{Math.ceil((captures.fullAt - now) / DAY_MS)}</span>
                      ),
                  });
    }
    const statItems = [
        {
            caption: text.capturesKinds,
            field: "usage.captures",
            label: text.capturesLeft,
            value: captureValue,
        },
        {
            field: "usage.resets",
            label: text.resets,
            value: refillValue,
        },
        {
            caption: text.autoLogKinds,
            field: "usage.autoLog",
            label: text.autoLog,
            value: limits.pro ? text.unlimited : <MutedCount>{FREE_AUTO_LOG}</MutedCount>,
        },
        {
            caption: text.thisYear,
            field: "usage.friends",
            label: text.friends,
            value: account.of({
                count: <MutedCount>{months}</MutedCount>,
                total: <MutedCount>{REFERRAL_YEARLY_CAP}</MutedCount>,
            }),
        },
    ];
    const limitRows: readonly { free: ReactNode; label: ReactNode; pro: ReactNode }[] = [
        {
            free: <MutedCount>{FREE_LIMITS.accounts}</MutedCount>,
            label: text.accounts,
            pro: text.unlimited,
        },
        {
            free: <MutedCount>{FREE_LIMITS.budgets}</MutedCount>,
            label: text.budgets,
            pro: text.unlimited,
        },
        {
            free: <MutedCount>{FREE_LIMITS.currencies}</MutedCount>,
            label: text.currencies,
            pro: text.everyOne,
        },
        {
            free: <MutedCount>{FREE_LIMITS.installmentApps}</MutedCount>,
            label: text.installmentApps,
            pro: text.unlimited,
        },
        {
            free: <MutedCount>{FREE_LIMITS.payoffPlans}</MutedCount>,
            label: text.payoffPlans,
            pro: text.unlimited,
        },
        {
            free: <MutedCount>{FREE_AUTO_LOG}</MutedCount>,
            label: text.autoLogMonth,
            pro: text.unlimited,
        },
        { free: text.no, label: text.syncBackup, pro: text.yes },
    ];
    let staleError: Error | null = null;
    if (limitsResult.isError) {
        staleError = limitsResult.error;
    } else if (referralsResult.isError) {
        staleError = referralsResult.error;
    }
    return (
        <div className={PAGE}>
            <SectionHead title={copy.sections.usage} />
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
            <StatStrip items={statItems} />
            {planState === "ends" ? (
                <UsageDowngrade />
            ) : (
                <>
                    <SettingsSection field="usage.thisHour" title={text.thisHour}>
                        {buckets.length === 0 ? (
                            <p className="text-app-body text-app-ink py-10 text-center font-medium">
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
                                                    <span className="font-mono tabular-nums">{projection.left}</span>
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
                    </SettingsSection>
                    <SettingsSection field="usage.limits" title={text.yourLimits}>
                        <Table aria-label={text.yourLimits.value} className="max-sm:text-app-label">
                            <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="ps-0">{text.limit}</TableHead>
                                    <TableHead
                                        align="end"
                                        className={cn("w-14", limits.pro ? "text-app-muted" : "text-app-ink")}
                                    >
                                        {text.free}
                                    </TableHead>
                                    <TableHead
                                        align="end"
                                        className={cn("w-24 pe-0", limits.pro ? "text-app-ink" : "text-app-muted")}
                                    >
                                        {text.pro}
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {limitRows.map(({ free, label, pro }, index) => (
                                    <TableRow key={index}>
                                        <TableCell className="ps-0 font-medium wrap-anywhere">{label}</TableCell>
                                        <TableCell
                                            align="end"
                                            className={cn(
                                                "whitespace-nowrap",
                                                limits.pro ? "text-app-muted" : "text-app-ink"
                                            )}
                                        >
                                            {free}
                                        </TableCell>
                                        <TableCell
                                            align="end"
                                            className={cn(
                                                "pe-0 whitespace-nowrap",
                                                limits.pro ? "text-app-ink" : "text-app-muted"
                                            )}
                                        >
                                            {pro}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </SettingsSection>
                    {months >= REFERRAL_YEARLY_CAP ? (
                        <SettingsSection title={copy.sections.invite}>
                            <SettingRow hint={inviteCopy.yearlyLimit} label={text.friends}>
                                <span className="text-app-body">
                                    {account.of({
                                        count: <MutedCount>{months}</MutedCount>,
                                        total: <MutedCount>{REFERRAL_YEARLY_CAP}</MutedCount>,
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
