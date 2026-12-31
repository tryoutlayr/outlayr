import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { useContext, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { useCategoryLabel } from "../overview/format";
import { useFlowDates, useFlowFormat } from "./format";
import { entriesLabelOf } from "./inspector";
import type { FlowEntry, RunningNet, SinceDeposit } from "./model";

interface DayActions {
    onSelect: (day: string) => void;
    selectedDay: string | null;
}

const ROW =
    "text-app-body hover:bg-muted h-auto w-full min-w-0 justify-start gap-3 rounded-none px-0 text-left aria-pressed:bg-muted";
const AMOUNT = "dash-figure text-app-label text-right font-medium tabular-nums";

export function DepositList({ flow, onSelect, selectedDay }: DayActions & { flow: RunningNet }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow").deposits;
    const fmt = useFlowFormat(ledger);
    const category = useCategoryLabel();
    const [expanded, setExpanded] = useState(false);
    const count = flow.deposits.length;
    const rows = expanded ? flow.deposits : flow.deposits.slice(-7);
    return (
        <section className="border-app-rule min-w-0 @[920px]:border-s @[920px]:ps-7">
            <div className="flex min-h-11 items-center justify-between gap-3 @[920px]:min-h-16">
                <h2 className="text-app-compact font-semibold">{copy.title}</h2>
                <span className="text-app-muted text-app-label">
                    {count === 1 ? copy.oneDay : copy.days({ count: String(count) })}
                </span>
            </div>
            <ul>
                {rows.toReversed().map((group, index) => {
                    const names = [
                        ...new Set(
                            group.entries.map(
                                (entry) => entry.note.trim() || category(entry.topId) || copy.marker.value
                            )
                        ),
                    ].join(" + ");
                    return (
                        <li
                            className={cn(
                                "border-app-rule border-t",
                                !expanded && index >= 4 && "hidden @[920px]:block"
                            )}
                            key={group.day}
                        >
                            <Button
                                variant="ghost"
                                aria-pressed={selectedDay === group.day}
                                className={cn(ROW, "min-h-11 @[920px]:min-h-14")}
                                data-inspected={selectedDay === group.day ? "" : undefined}
                                onClick={() => onSelect(group.day)}
                                type="button"
                            >
                                <time
                                    className="text-app-muted text-app-label w-14 shrink-0 font-normal"
                                    dateTime={group.day}
                                >
                                    {fmt.date(group.day)}
                                </time>
                                <span className="min-w-0 flex-1 truncate">{names}</span>
                                <span className={cn(AMOUNT, "text-app-income")}>{fmt.signed(group.amount)}</span>
                                <Glyph className="text-app-muted" icon={ArrowRight01Icon} size={14} />
                            </Button>
                        </li>
                    );
                })}
            </ul>
            {count > 4 ? (
                <div className={cn("border-app-rule border-t pt-3", count <= 7 && "@[920px]:hidden")}>
                    <Button
                        aria-expanded={expanded}
                        onClick={() => setExpanded(!expanded)}
                        type="button"
                        variant="outline"
                    >
                        {expanded ? copy.showLess : copy.all({ count: String(flow.depositCount) })}
                    </Button>
                </div>
            ) : null}
        </section>
    );
}

export function ExpenseList({
    entries,
    onSelect,
    selectedDay,
    summary,
}: DayActions & { entries: readonly FlowEntry[]; summary?: SinceDeposit }) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { open } = useAccountFlows();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useFlowFormat(ledger);
    const installmentLabel = useInstallmentLabel();
    const [expanded, setExpanded] = useState(false);
    const dates = useFlowDates(fmt.date);
    const day = summary?.day ?? entries[0]?.day;
    if (!day) {
        return null;
    }
    return (
        <section className="border-app-rule border-t">
            <div className="flex min-h-14 items-center justify-between gap-3">
                <h2 className="text-app-compact max-md:text-app-title min-w-0 font-semibold">
                    {summary ? dates.range(day, summary.to) : fmt.date(day)}
                    {summary ? <> · {entriesLabelOf(copy)(entries.length)}</> : null}
                </h2>
                {summary ? (
                    <Button
                        aria-expanded={expanded}
                        onClick={() => setExpanded(!expanded)}
                        type="button"
                        variant="outline"
                    >
                        {expanded ? copy.deposits.showLess : copy.categoryPanel.viewEntries}
                    </Button>
                ) : (
                    <span className="text-app-label text-app-muted">{entriesLabelOf(copy)(entries.length)}</span>
                )}
            </div>
            {!summary || expanded ? (
                <ul data-flow-entries>
                    {entries
                        .toSorted((a, b) => b.at - a.at)
                        .map((entry) => (
                            <li className="border-app-rule border-t" key={entry.key}>
                                <Button
                                    variant="ghost"
                                    className={cn(ROW, "min-h-11", selectedDay === entry.day && "bg-muted")}
                                    onClick={() => onSelect(entry.day)}
                                    type="button"
                                >
                                    {summary ? (
                                        <time
                                            className="text-app-muted text-app-label w-14 shrink-0 font-normal"
                                            dateTime={entry.day}
                                        >
                                            {fmt.date(entry.day)}
                                        </time>
                                    ) : null}
                                    <span className="flex min-w-0 flex-1 flex-col">
                                        <span className="min-w-0 truncate">{entry.merchant}</span>
                                        {entry.installment ? (
                                            <span className="text-muted-foreground text-app-caption min-w-0 truncate">
                                                {installmentLabel(entry.installment)}
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className={AMOUNT}>{fmt.entrySigned(entry, -1)}</span>
                                    <Glyph className="text-app-muted" icon={ArrowRight01Icon} size={14} />
                                </Button>
                            </li>
                        ))}
                </ul>
            ) : null}
            {!summary && incomeTracking ? (
                <Button
                    className="mt-4"
                    onClick={() =>
                        open({
                            accountId: filters.accounts.length === 1 ? filters.accounts[0] : undefined,
                            income: true,
                            kind: "entry",
                        })
                    }
                    type="button"
                    variant="outline"
                >
                    <Glyph icon={Add01Icon} size={16} />
                    {copy.deposits.addIncome}
                </Button>
            ) : null}
        </section>
    );
}
