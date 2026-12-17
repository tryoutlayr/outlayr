import { useQuery } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { limitsQuery } from "@/lib/account-state";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import { useLedgerBooks } from "@/lib/ledger-db";
import type { PaywallTrigger } from "@/lib/paywall-trigger";
import { cn } from "@/lib/utils";

import { SettingRow, SettingsSection } from "./parts";
import { usageRowOf } from "./plan-reason";
import type { UsageRow } from "./plan-reason";
import { planCounts } from "./plan-usage";

export function UsageTable({ endsSoon = false, reason }: { endsSoon?: boolean; reason?: PaywallTrigger }) {
    if (endsSoon) {
        return <UsageDowngrade />;
    }
    return <UsageDetail reason={reason} />;
}

function UsageDetail({ reason }: { reason?: PaywallTrigger }) {
    const copy = useIntlayer("plan");
    const profiles = useIntlayer("profiles");
    const settings = useIntlayer("dashboard-settings");
    const { use } = copy;
    const counts = planCounts(useLedgerBooks(), useQuery(limitsQuery).data);
    if (reason === "profiles") {
        return (
            <SettingsSection title={use.title}>
                <SettingRow hint={profiles.proReason} label={profiles.title}>
                    <span className="text-app-body">{copy.granted.plan}</span>
                </SettingRow>
            </SettingsSection>
        );
    }
    if (reason === "import") {
        return (
            <SettingsSection title={use.title}>
                <SettingRow hint={copy.importOver} label={copy.fileImport}>
                    <span className="text-app-body">{copy.granted.plan}</span>
                </SettingRow>
            </SettingsSection>
        );
    }
    const stopped = usageRowOf(reason);
    const rows = [
        { free: FREE_LIMITS.accounts, key: "accounts", label: use.accounts, using: counts.accounts },
        { free: FREE_LIMITS.currencies, key: "currencies", label: use.currencies, using: counts.currencies },
        { free: FREE_LIMITS.budgets, key: "budgets", label: use.budgets, using: counts.budgets },
        { free: FREE_LIMITS.captures, key: "captures", label: use.captures, using: counts.captures },
        {
            free: FREE_AUTO_LOG,
            key: "autoLog",
            label: use.autoLog,
            using: null,
        },
        {
            free: FREE_LIMITS.installmentApps,
            key: "installmentApps",
            label: use.installmentApps,
            using: counts.installmentApps,
        },
        { free: FREE_LIMITS.payoffPlans, key: "payoffPlans", label: use.payoffPlans, using: counts.payoffPlans },
    ] satisfies readonly {
        free: number;
        key: UsageRow | "autoLog";
        label: ReactNode;
        using: number | null;
    }[];
    const markOf = (key: UsageRow | "autoLog") => {
        if (key !== stopped) {
            return null;
        }
        if (key === "accounts") {
            return reason === "people" ? copy.addPerson : copy.addAccount;
        }
        return copy.stoppedHere;
    };
    return (
        <SettingsSection title={use.title}>
            <Table aria-label={use.title.value} className="max-sm:text-app-label">
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className="ps-0">{settings.usage.feature}</TableHead>
                        <TableHead align="end" className="w-16 max-sm:w-14">
                            {use.using}
                        </TableHead>
                        <TableHead align="end" className="w-24 pe-0 max-sm:w-20">
                            {use.limit}
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map(({ free, key, label, using }) => {
                        const over = using !== null && using > free;
                        const mark = markOf(key);
                        return (
                            <TableRow key={label.value}>
                                <TableCell className="ps-0 align-top">
                                    <span className="block wrap-anywhere">{label}</span>
                                    {mark ? <span className="text-app-warn text-app-caption block">{mark}</span> : null}
                                </TableCell>
                                <TableCell align="end" className="align-top">
                                    {key === "autoLog" ? (
                                        <span className="text-app-muted text-app-label whitespace-nowrap">
                                            {copy.onPhone}
                                        </span>
                                    ) : (
                                        <span
                                            className={cn(
                                                "font-mono tabular-nums",
                                                over && "text-app-warn font-medium"
                                            )}
                                        >
                                            {using}
                                        </span>
                                    )}
                                </TableCell>
                                <TableCell align="end" className="pe-0 align-top">
                                    <span className="text-app-muted font-mono tabular-nums">{free}</span>
                                </TableCell>
                            </TableRow>
                        );
                    })}
                </TableBody>
            </Table>
            <p className="text-app-muted text-app-label py-3">{use.offOnFree}</p>
        </SettingsSection>
    );
}

export function UsageDowngrade() {
    const copy = useIntlayer("plan");
    const { use } = copy;
    const rows = [
        { free: FREE_LIMITS.accounts, key: "accounts", label: use.accounts },
        { free: FREE_LIMITS.budgets, key: "budgets", label: use.budgets },
        { free: FREE_LIMITS.captures, key: "captures", label: use.captures },
    ] satisfies readonly { free: number; key: UsageRow; label: ReactNode }[];
    return (
        <SettingsSection title={use.onFree}>
            <Table aria-label={use.onFree.value} className="max-sm:text-app-label">
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className="ps-0">{use.limit}</TableHead>
                        <TableHead align="end">{copy.confirm.now}</TableHead>
                        <TableHead align="end" className="w-24 pe-0">
                            {use.onFree}
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    {rows.map(({ free, key, label }) => (
                        <TableRow key={key}>
                            <TableCell className="ps-0 wrap-anywhere">{label}</TableCell>
                            <TableCell align="end" className="whitespace-nowrap">
                                {copy.confirm.unlimited}
                            </TableCell>
                            <TableCell align="end" className="pe-0">
                                <span className="font-mono tabular-nums">{free}</span>
                            </TableCell>
                        </TableRow>
                    ))}
                </TableBody>
            </Table>
        </SettingsSection>
    );
}
