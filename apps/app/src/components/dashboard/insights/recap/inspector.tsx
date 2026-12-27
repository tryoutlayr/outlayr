import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { foldParts, partsBetween, total } from "@/lib/dashboard-series-ledger";
import type { LedgerRow } from "@/lib/dashboard-series-ledger";
import type { Period } from "@/lib/dashboard-series-period";
import { viewTransition } from "@/lib/motion";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import { useInsightsFormat } from "../format";
import type { Daybook } from "../overview/days";
import { useCategoryLabel } from "../overview/format";
import { FIGURE } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { InspectorPane } from "../shell/parts";
import type { RecapSelection } from "./search";

const ENTRY_DOT = 9;

function scopeNameOf(accounts: readonly string[], nameOf: (id: string) => string, all: string) {
    const names = accounts.map(nameOf).filter((name) => name !== "");
    return names.length === 0 ? all : names.join(", ");
}

function countLineOf(copy: ReturnType<typeof useIntlayer<"dashboard-insights-recap">>, count: number) {
    return count === 1 ? copy.evidence.expenseOne.value : copy.evidence.expenseMany({ count: String(count) }).value;
}

function EntriesList({
    categoryColor,
    categoryLabel,
    entries,
    searchOf,
}: {
    categoryColor: (id: string | null) => string;
    categoryLabel: (id: string | null) => string;
    entries: readonly LedgerRow[];
    searchOf: (entry: LedgerRow) => ReturnType<typeof transactionsSearchOf> & { entry: string };
}) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const installmentLabel = useInstallmentLabel();
    if (entries.length === 0) {
        return null;
    }
    const linkClass =
        "focus-visible:outline-app-tint flex min-h-11 items-center gap-2.5 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2";
    return (
        <ul className="m-0 list-none p-0">
            {entries.map((entry) => {
                const category = categoryLabel(entry.topId) || categoryLabel(entry.categoryId);
                const title = entry.note.trim() || category;
                const account = entry.accountId === null ? "" : (ledger.accounts.get(entry.accountId)?.name ?? "");
                const { installment } = entry;
                const meta = [fmt.date(entry.day), account, category, installment ? installmentLabel(installment) : ""]
                    .filter((part) => part !== "")
                    .join(" · ");
                const content = (
                    <>
                        <span
                            aria-hidden
                            className="inline-block shrink-0 rounded-full"
                            style={{
                                background: categoryColor(entry.topId),
                                height: ENTRY_DOT,
                                width: ENTRY_DOT,
                            }}
                        />
                        <span className="min-w-0 flex-1">
                            <span className="text-app-label block truncate font-medium">{title}</span>
                            <span className="text-muted-foreground text-app-caption block truncate">{meta}</span>
                        </span>
                        <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                            {fmt.entry(entry)}
                        </span>
                        <span aria-hidden className="text-muted-foreground shrink-0">
                            ›
                        </span>
                    </>
                );
                return (
                    <li className="border-app-rule border-t" key={entry.key}>
                        {installment ? (
                            <Link
                                className={linkClass}
                                params={{ planId: installment.planId }}
                                to="/installments/$planId"
                                viewTransition={viewTransition("push-left")}
                            >
                                {content}
                            </Link>
                        ) : (
                            <Link
                                className={linkClass}
                                search={searchOf(entry)}
                                to="/transactions"
                                viewTransition={viewTransition("push-left")}
                            >
                                {content}
                            </Link>
                        )}
                    </li>
                );
            })}
        </ul>
    );
}

/** The selected day or category evidence: docked at xl, a sheet below it, a drawer on phones. */
export function RecapInspector({
    book,
    month,
    onClose,
    selection,
}: {
    book: Daybook;
    month: Period;
    onClose: () => void;
    selection: RecapSelection | null;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-recap");
    const fmt = useInsightsFormat(ledger);
    const dateFmt = useDateFormat();
    const categoryLabel = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const scopeName = scopeNameOf(
        filters.accounts,
        (id) => ledger.accounts.get(id)?.name ?? "",
        copy.evidence.allAccounts.value
    );

    let title = "";
    let dateLabel = "";
    let spent = 0;
    let footerLabel = "";
    let footerValue = 0;
    let entries: readonly LedgerRow[] = [];
    let transactions: ReturnType<typeof transactionsSearchOf> | null = null;

    if (selection?.kind === "day") {
        const cell = book.kind === "year" ? undefined : book.days.find((day) => day.day === selection.day);
        if (cell !== undefined) {
            const { entries: cellEntries, spent: cellSpent } = cell;
            title = dateFmt.weekday(cell.day);
            dateLabel = fmt.date(cell.day);
            spent = cellSpent;
            footerLabel = copy.evidence.spentThrough({ date: dateLabel }).value;
            footerValue = book.kind === "year" ? 0 : (book.cumulative.get(cell.day) ?? 0);
            entries = cellEntries;
            transactions = transactionsSearchOf({
                accounts: filters.accounts,
                ...spanLinkOf({ days: 1, from: cell.day, key: cell.day, to: cell.day }, ledger.today),
                type: "expenses",
            });
        }
    } else if (selection?.kind === "category") {
        const category = ledger.categories.get(selection.categoryId);
        if (category !== undefined) {
            title = categoryLabel(selection.categoryId);
            dateLabel = fmt.spanShort(month);
            const through = ledger.today < month.to ? ledger.today : month.to;
            const rows = partsBetween(ledger, { accounts: filters.accounts }, month.from, through, false).filter(
                (row) => row.topId === selection.categoryId
            );
            spent = total(ledger, rows);
            footerLabel = copy.evidence.spentIn({ month: fmt.spanShort(month) }).value;
            footerValue = spent;
            entries = foldParts(rows).toSorted((a, b) => b.at - a.at || a.id.localeCompare(b.id));
            transactions = transactionsSearchOf({
                accounts: filters.accounts,
                ...spanLinkOf(month, ledger.today),
                category: selection.categoryId,
                type: "expenses",
            });
        }
    }

    const open = selection !== null && transactions !== null;
    const countLine = countLineOf(copy, entries.length);
    const subtitle = selection?.kind === "category" ? `${dateLabel} · ${countLine}` : `${countLine} · ${scopeName}`;
    const selectionKey = selection?.kind === "day" ? selection.day : (selection?.categoryId ?? "");

    return (
        <InspectorPane onClose={onClose} open={open} title={title}>
            {!open || transactions === null ? null : (
                <div className="pt-3" data-recap="evidence" key={`${month.key}:${selectionKey}`}>
                    <div className="pb-5">
                        <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>{fmt.amount(spent)}</div>
                        <div className="text-muted-foreground text-app-label mt-1">{subtitle}</div>
                    </div>
                    {entries.length === 0 ? (
                        <div className="border-app-rule text-muted-foreground text-app-label border-t py-3">
                            {copy.evidence.noExpenses({ date: dateLabel }).value}
                        </div>
                    ) : (
                        <EntriesList
                            categoryColor={categoryColor}
                            categoryLabel={categoryLabel}
                            entries={entries}
                            searchOf={(entry) => ({ ...transactions, entry: entry.id })}
                        />
                    )}
                    <div className="border-app-rule text-app-label flex min-h-11 items-center justify-between gap-3 border-t">
                        <span>{footerLabel}</span>
                        <span className={`${FIGURE} font-medium whitespace-nowrap`}>{fmt.amount(footerValue)}</span>
                    </div>
                    {entries.length === 0 ? null : (
                        <div className="border-app-rule mt-4 border-t pt-4">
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
                </div>
            )}
        </InspectorPane>
    );
}
