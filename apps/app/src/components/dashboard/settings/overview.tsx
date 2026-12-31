"use client";

import ReloadIcon from "@hugeicons/core-free-icons/ReloadIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useQuery } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDateFormat, timeOfDay } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { toast } from "@/components/ui/toast";
import { connectionsQuery, planQuery } from "@/lib/account-state";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import type { SyncStatus } from "@/lib/sync-status";
import { useViewport } from "@/lib/viewport";

import { useBankFiling, useBankLink, BankLinkDialogs } from "./banks";
import { useNeedsSignIn, useSettingsLive } from "./directory";
import { FindSettingButton, SettingsHubList } from "./nav";
import { PageHeader, SettingRow, SettingsSection, StatStrip } from "./parts";
import {
    AccentRow,
    AnimatedChartsRow,
    ClockRow,
    IncomeTrackingRow,
    InstallmentsByMonthRow,
    ShowCentsRow,
    ThemeRow,
} from "./quick-controls";

function usePlanStat() {
    const copy = useIntlayer("dashboard-settings");
    const planCopy = useIntlayer("plan");
    const { limits } = useSettingsLive();
    const plan = useQuery(planQuery);
    if (limits === undefined || limits === null) {
        return {
            caption: <Skeleton className="h-4 w-16" />,
            value: <Skeleton className="h-7 w-12" />,
        };
    }
    const tier = limits.pro ? copy.usage.pro : copy.usage.free;
    const term = plan.data?.plan;
    const termName = term === "annual" || term === "monthly" || term === "lifetime" ? planCopy.names[term] : null;
    const caption = limits.pro
        ? (termName ?? (plan.isPending ? <Skeleton className="h-4 w-16" /> : undefined))
        : undefined;
    return { caption, value: tier };
}

function useSyncStat() {
    const copy = useIntlayer("dashboard-settings");
    const syncCopy = useIntlayer("dashboard-sync");
    const { ledger } = useDashboard();
    const { clockTime } = useDisplayFormat();
    const date = useDateFormat();
    const { sync } = useSettingsLive();
    const syncValues: Record<SyncStatus, ReactNode> = {
        failed: syncCopy.notSyncing,
        syncing: syncCopy.syncing,
        upToDate: syncCopy.upToDate,
    };
    const value = syncValues[sync.status];
    let caption: ReactNode = syncCopy.notYet;
    if (sync.lastSyncedAt !== null) {
        const at = sync.lastSyncedAt;
        const offset = ledger.offsetAt(at);
        const day = isoDay(at, offset);
        const label = day === ledger.today ? copy.frame.today.value : date.day(day);
        caption = `${label}, ${clockTime(timeOfDay(at, offset))}`;
    }
    return { caption, value };
}

function useConnectionsStat() {
    const { banks, relink } = useSettingsLive();
    const agents = useQuery(connectionsQuery).data;
    const needsSignIn = useNeedsSignIn();
    if (banks === undefined || banks === null || agents === undefined) {
        return {
            caption: relink > 0 ? needsSignIn(relink) : undefined,
            value: <Skeleton className="h-7 w-10" />,
        };
    }
    return {
        caption: relink > 0 ? needsSignIn(relink) : undefined,
        value: String(banks.accounts.length + agents.length),
    };
}

function useCategoriesStat() {
    const copy = useIntlayer("dashboard-settings");
    const { ledger } = useDashboard();
    const live = ledger.books.categories.filter((row) => row.deletedAt === null);
    const top = live.filter((row) => row.parentId === null).length;
    const children = live.length - top;
    const caption = children === 1 ? copy.frame.subcategoryOne : copy.frame.subcategoryMany({ count: children });
    return { caption, value: String(top) };
}

function OverviewDesktop() {
    const copy = useIntlayer("dashboard-settings");
    const banksCopy = useIntlayer("dashboard-banks");
    const syncCopy = useIntlayer("dashboard-sync");
    const committer = useLedgerCommitter();
    const { sync, banks } = useSettingsLive();
    const accounts = banks?.accounts ?? [];
    const relink = accounts.filter((account) => account.status === "relink");
    const link = useBankLink(accounts);
    const file = useBankFiling();
    const plan = usePlanStat();
    const syncStat = useSyncStat();
    const connectionsStat = useConnectionsStat();
    const categoriesStat = useCategoriesStat();
    const sendNow = () => {
        committer.resume();
        if (sync.status === "upToDate") {
            toast(syncCopy.sent.value);
        }
    };
    return (
        <div className="flex min-w-0 flex-col gap-6">
            <div>
                <PageHeader
                    action={
                        <Button onClick={sendNow} size="sm" variant="outline">
                            <HugeiconsIcon icon={ReloadIcon} size={16} />
                            {syncCopy.syncNow}
                        </Button>
                    }
                    title={copy.frame.overview}
                />
                <StatStrip
                    items={[
                        { ...plan, label: copy.sections.plan, to: "/settings/plan" },
                        { ...syncStat, label: copy.sections.sync, to: "/settings/sync" },
                        { ...connectionsStat, label: copy.sections.connections, to: "/settings/connections" },
                        { ...categoriesStat, label: copy.sections.categories, to: "/settings/categories" },
                    ]}
                />
            </div>
            {relink.length > 0 ? (
                <SettingsSection
                    action={
                        <Link
                            className="text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs outline-none hover:underline focus-visible:ring-2"
                            to="/settings/connections"
                            viewTransition={viewTransition("dissolve")}
                        >
                            {copy.account.manage}
                        </Link>
                    }
                    title={copy.sections.connections}
                >
                    {relink.map((account) => (
                        <SettingRow
                            hint={<span className="text-app-warn">{banksCopy.statuses.relink}</span>}
                            key={account.id}
                            label={`${account.institution} · ${account.name}`}
                        >
                            <Button
                                disabled={link.busy}
                                onClick={() => link.open({ query: account.institution, repair: account.id })}
                                size="sm"
                                variant="outline"
                            >
                                {banksCopy.signInAgain}
                            </Button>
                        </SettingRow>
                    ))}
                </SettingsSection>
            ) : null}
            <SettingsSection title={copy.appearance.title}>
                <ThemeRow />
                <AccentRow />
                <AnimatedChartsRow />
            </SettingsSection>
            <SettingsSection title={copy.money.title}>
                <ShowCentsRow />
                <IncomeTrackingRow />
                <InstallmentsByMonthRow />
            </SettingsSection>
            <SettingsSection title={copy.sections.time}>
                <ClockRow />
            </SettingsSection>
            <BankLinkDialogs accounts={accounts} link={link} onFile={file} />
        </div>
    );
}

function HubPhone() {
    const copy = useIntlayer("dashboard-settings");
    return (
        <div className="flex min-w-0 flex-col gap-2 pb-6 lg:hidden">
            <h1 className="text-app-heading flex min-h-[58px] items-center font-semibold" data-settings-heading>
                {copy.title}
            </h1>
            <FindSettingButton showKeycap={false} />
            <div className="mt-2">
                <SettingsHubList />
            </div>
            <div className="mt-6">
                <SettingsSection title={copy.frame.quickPreferences}>
                    <ThemeRow />
                    <AccentRow />
                    <ShowCentsRow />
                    <ClockRow />
                </SettingsSection>
            </div>
        </div>
    );
}

export function SettingsOverview() {
    const wide = useViewport({ atLeast: 64 });
    return wide ? (
        <div className="max-lg:hidden">
            <OverviewDesktop />
        </div>
    ) : (
        <HubPhone />
    );
}
