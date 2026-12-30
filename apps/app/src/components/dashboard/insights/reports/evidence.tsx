import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { NO_TAG } from "@/components/dashboard/transactions/options";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";
import { viewTransition } from "@/lib/motion";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import type { TransactionsLinkSearch } from "../flow/links";
import { useInsightsFormat } from "../format";
import { useCategoryLabel } from "../overview/format";
import { InspectorPane } from "../shell/parts";
import type { Definition, Report } from "./model";
import { monthsOf } from "./reading";
import { entriesOf, selectedRow } from "./selection";
import type { ReportSelection } from "./selection";
import type { ReportWords } from "./words";

const SHOWN_MERCHANTS = 4;

const TRANSACTION_TYPE: Record<Report["measure"], "all" | "expenses" | "income"> = {
    average: "expenses",
    count: "expenses",
    income: "income",
    net: "all",
    spending: "expenses",
};

function scopeSearchOf({
    definition,
    entries,
    ledger,
    report,
    selection,
}: {
    definition: Definition;
    entries: readonly LedgerRow[];
    ledger: Ledger;
    report: Report;
    selection: ReportSelection;
}): TransactionsLinkSearch | null {
    const selectedColumn =
        selection.columnKey === null ? undefined : report.columns.find((column) => column.key === selection.columnKey);
    const [first] = report.columns;
    const last = report.columns.at(-1);
    const from = selectedColumn?.from ?? first?.from ?? ledger.today;
    const rawTo = selectedColumn?.to ?? last?.to ?? ledger.today;
    const to = rawTo < ledger.today ? rawTo : ledger.today;
    let accounts: readonly string[] = definition.accounts;
    let category: string | undefined;
    let merchants: readonly string[] | undefined;
    let tags = definition.tags.join(",");
    if (selection.kind === "other") {
        return null;
    }
    if (selection.kind === "row") {
        switch (definition.rows) {
            case "category": {
                category = selection.rowId;
                break;
            }
            case "subcategory": {
                // Transactions matches top-level categories only, including all their children.
                return null;
            }
            case "merchant": {
                merchants = [...new Set(entries.map((entry) => entry.note.trim()).filter(Boolean))];
                if (merchants.length === 0) {
                    return null;
                }
                break;
            }
            case "tag": {
                // Transactions can union tags but cannot intersect two independent tag filters.
                if (definition.tags.length > 0 && !definition.tags.includes(selection.rowId)) {
                    return null;
                }
                tags = selection.rowId || NO_TAG;
                break;
            }
            default: {
                if (!selection.rowId) {
                    return null;
                }
                accounts = [selection.rowId];
                break;
            }
        }
    }
    // Net with no category falls back to every type, which would add transfers the report never counted.
    if (report.measure === "net" && category === undefined) {
        return null;
    }
    return transactionsSearchOf({
        accounts,
        ...spanLinkOf({ days: 1, from, key: selectedColumn?.key ?? "report", to }, ledger.today),
        category,
        merchants,
        tags,
        type: TRANSACTION_TYPE[report.measure],
    });
}

const entryMeta = (date: string, account: string, installment: string) =>
    [date, account, installment].filter((part) => part !== "").join(" · ");

interface EvidenceBodyProps {
    definition: Definition;
    entries: readonly LedgerRow[];
    ledger: Ledger;
    report: Report;
    selection: ReportSelection;
    words: ReportWords;
}

function EvidenceBody({ definition, entries, ledger, report, selection, words }: EvidenceBodyProps) {
    const copy = useIntlayer("dashboard-insights-reports");
    const fmt = useInsightsFormat(ledger);
    const categoryLabel = useCategoryLabel();
    const installmentLabel = useInstallmentLabel();
    const selectedColumn =
        selection.columnKey === null ? undefined : report.columns.find((column) => column.key === selection.columnKey);
    const row = selectedRow(report, selection);
    const index =
        selectedColumn === undefined ? -1 : report.columns.findIndex((each) => each.key === selectedColumn.key);
    let figureValue = 0;
    if (row !== null) {
        figureValue = index === -1 ? row.total : (row.values[index] ?? 0);
    }
    let spanName = words.rangeName(monthsOf(report.columns, ledger.today.slice(0, 7)));
    if (selectedColumn !== undefined) {
        spanName = words.columnName(definition.columns, selectedColumn, report.columns);
    }
    const count = entries.length;
    const countLabel =
        count === 1
            ? copy.evidence.entryOne({ count: "1" }).value
            : copy.evidence.entryMany({ count: String(count) }).value;
    const entryAmount = (entry: LedgerRow) => {
        if (report.measure === "net") {
            return fmt.entrySigned(entry, entry.income ? 1 : -1);
        }
        return fmt.entry(entry);
    };
    const nameOf = (entry: LedgerRow) => {
        const note = entry.note.trim();
        if (note !== "") {
            return note;
        }
        const category = categoryLabel(entry.categoryId) || categoryLabel(entry.topId);
        return category || copy.specials.noMerchant.value;
    };
    const merchantTotals = new Map<string, { count: number; name: string; total: number }>();
    for (const entry of entries) {
        const name = nameOf(entry);
        let value = entry.amount;
        if (report.measure === "net") {
            value = entry.income ? entry.amount : -entry.amount;
        }
        const known = merchantTotals.get(name);
        if (known === undefined) {
            merchantTotals.set(name, { count: 1, name, total: value });
        } else {
            known.count += 1;
            known.total += value;
        }
    }
    const merchants = [...merchantTotals.values()]
        .toSorted((a, b) => Math.abs(b.total) - Math.abs(a.total))
        .slice(0, SHOWN_MERCHANTS);
    const merchantMax = Math.max(...merchants.map((merchant) => Math.abs(merchant.total)), 0);
    const transactions = scopeSearchOf({ definition, entries, ledger, report, selection });
    const merchantAmount = (value: number) => (report.measure === "net" ? fmt.signed(value) : fmt.amount(value));
    const rowColor = row?.label.color ?? "var(--color-app-strong)";
    return (
        <div
            className="pt-3"
            data-report="evidence"
            key={`${selection.kind}:${row?.label.id}:${selection.columnKey ?? "all"}`}
        >
            <div className="pb-5">
                <div className="text-app-figure text-app-ink font-semibold tabular-nums">
                    {words.measureValue(report.measure, figureValue)}
                </div>
                <div className="text-muted-foreground text-app-label mt-1">
                    {spanName} · {countLabel}
                </div>
            </div>
            {entries.length === 0 ? (
                <div className="border-app-rule text-muted-foreground text-app-label border-t py-3">
                    {copy.evidence.noEntries}
                </div>
            ) : (
                <>
                    {merchants.length === 0 ? null : (
                        <section className="mb-5">
                            <h3 className="text-app-title font-semibold">{copy.evidence.merchants}</h3>
                            <ul className="m-0 mt-1 list-none p-0">
                                {merchants.map((merchant) => (
                                    <li
                                        className="border-app-rule flex min-h-12 items-center gap-3 border-b py-2 last:border-b-0"
                                        key={merchant.name}
                                    >
                                        <span className="w-20 min-w-0 shrink-0">
                                            <span
                                                className="text-app-label block truncate font-medium"
                                                title={merchant.name}
                                            >
                                                {merchant.name}
                                            </span>
                                            <span className="text-muted-foreground text-app-caption block">
                                                {merchant.count === 1
                                                    ? copy.evidence.entryOne({ count: "1" }).value
                                                    : copy.evidence.entryMany({ count: String(merchant.count) }).value}
                                            </span>
                                        </span>
                                        <span
                                            aria-hidden
                                            className="bg-app-fill h-[7px] min-w-0 flex-1 overflow-hidden rounded-[2px]"
                                        >
                                            <ChartSpan
                                                value={
                                                    merchantMax === 0
                                                        ? 0
                                                        : (Math.abs(merchant.total) / merchantMax) * 100
                                                }
                                                className="block h-full rounded-[2px]"
                                                style={{
                                                    background: rowColor,
                                                }}
                                            />
                                        </span>
                                        <span className="dash-figure text-app-label shrink-0 font-medium whitespace-nowrap">
                                            {merchantAmount(merchant.total)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section>
                        <h3 className="text-app-title font-semibold">{copy.evidence.entries}</h3>
                        <ul className="m-0 mt-1 list-none p-0">
                            {entries.map((entry, entryIndex) => {
                                const account =
                                    entry.accountId === null ? "" : (ledger.accounts.get(entry.accountId)?.name ?? "");
                                const { installment } = entry;
                                const details = (
                                    <>
                                        <span
                                            aria-hidden
                                            className="inline-block size-[9px] shrink-0 rounded-full"
                                            style={{ background: rowColor }}
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-medium">{nameOf(entry)}</span>
                                            <span className="text-muted-foreground text-app-caption block truncate">
                                                {entryMeta(
                                                    fmt.date(entry.day),
                                                    account,
                                                    installment ? installmentLabel(installment) : ""
                                                )}
                                            </span>
                                        </span>
                                        <span className="dash-figure text-app-label shrink-0 font-medium whitespace-nowrap">
                                            {entryAmount(entry)}
                                        </span>
                                    </>
                                );
                                const className = "flex min-h-12 items-center gap-2.5 py-2";
                                const linkClass = `${className} focus-visible:outline-app-tint outline-none focus-visible:outline-2 focus-visible:outline-offset-2`;
                                let rowContent: ReactNode;
                                if (installment) {
                                    rowContent = (
                                        <Link
                                            className={linkClass}
                                            params={{ planId: installment.planId }}
                                            to="/installments/$planId"
                                            viewTransition={viewTransition("push-left")}
                                        >
                                            {details}
                                            <Glyph
                                                className="text-muted-foreground shrink-0"
                                                icon={ArrowRight01Icon}
                                                size={14}
                                            />
                                        </Link>
                                    );
                                } else if (transactions === null) {
                                    rowContent = <div className={className}>{details}</div>;
                                } else {
                                    rowContent = (
                                        <Link
                                            className={linkClass}
                                            search={{ ...transactions, entry: entry.id }}
                                            to="/transactions"
                                            viewTransition={viewTransition("push-left")}
                                        >
                                            {details}
                                            <Glyph
                                                className="text-muted-foreground shrink-0"
                                                icon={ArrowRight01Icon}
                                                size={14}
                                            />
                                        </Link>
                                    );
                                }
                                return (
                                    <li
                                        className="border-app-rule border-b last:border-b-0"
                                        key={`${entry.id}:${entryIndex}`}
                                    >
                                        {rowContent}
                                    </li>
                                );
                            })}
                        </ul>
                    </section>
                    {transactions === null ? null : (
                        <div className="border-app-rule mt-4 border-t pt-4 pb-2">
                            <Button
                                nativeButton={false}
                                render={
                                    <Link
                                        search={transactions}
                                        to="/transactions"
                                        viewTransition={viewTransition("push-left")}
                                    />
                                }
                                type="button"
                                variant="outline"
                            >
                                {copy.evidence.openTransactions}
                            </Button>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

export interface ReportInspectorProps {
    definition: Definition;
    ledger: Ledger;
    onClose: () => void;
    report: Report;
    selection: ReportSelection | null;
    words: ReportWords;
}

/** The selected chart segment or pivot cell, docked at xl, a sheet below it, a drawer on phones. */
export function ReportInspector({ definition, ledger, onClose, report, selection, words }: ReportInspectorProps) {
    const { copy } = words;
    const row = selection === null ? null : selectedRow(report, selection);
    let title = "";
    if (selection !== null) {
        if (selection.kind === "total") {
            title = copy.table.total.value;
        } else if (row === null) {
            title = copy.noData.title.value;
        } else {
            title = words.rowName(row.label, definition.rows);
        }
    }
    const entries = selection === null ? [] : entriesOf(report, selection);
    return (
        <InspectorPane onClose={onClose} open={selection !== null} title={title}>
            {selection === null ? null : (
                <EvidenceBody
                    definition={definition}
                    entries={entries}
                    ledger={ledger}
                    report={report}
                    selection={selection}
                    words={words}
                />
            )}
        </InspectorPane>
    );
}
