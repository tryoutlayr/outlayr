import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { viewTransition } from "@/lib/motion";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import { useInsightsFormat } from "../format";
import { useCategoryColors } from "../shell/colors";
import { InspectorPane } from "../shell/parts";
import type { Daybook } from "./days";
import { useCategoryLabel, useDaybookFormat } from "./format";

export function EvidenceInspector({
    book,
    onClose,
    selected,
}: {
    book: Daybook;
    onClose: () => void;
    selected: string | null;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-overview");
    const fmt = useInsightsFormat(ledger);
    const dayFmt = useDaybookFormat();
    const dateFmt = useDateFormat();
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const installmentLabel = useInstallmentLabel();

    const day = book.kind === "year" ? null : (book.days.find((cell) => cell.day === selected) ?? null);
    const month = book.kind === "year" ? (book.months.find((cell) => cell.key === selected) ?? null) : null;
    const cell = day ?? month;
    const open = cell !== null;
    let title = "";
    if (day !== null) {
        title = dateFmt.weekday(day.day);
    } else if (month !== null) {
        title = dayFmt.monthYear(month.key);
    }

    const entries = cell?.entries ?? [];
    const spent = cell?.spent ?? 0;
    let dateLabel = "";
    if (day !== null) {
        dateLabel = fmt.date(day.day);
    } else if (month !== null) {
        dateLabel = dayFmt.monthLong(month.key);
    }
    const spentThrough = selected === null ? 0 : (book.cumulative.get(selected) ?? 0);
    const accountNames = filters.accounts
        .map((id) => ledger.accounts.get(id)?.name ?? "")
        .filter((name) => name !== "");
    const scopeName = accountNames.length === 0 ? copy.evidence.allAccounts.value : accountNames.join(", ");
    const countLine =
        entries.length === 1
            ? copy.evidence.expenseOne.value
            : copy.evidence.expenseMany({ count: String(entries.length) }).value;
    let range = { from: "", to: "" };
    if (day !== null) {
        range = spanLinkOf({ days: 1, from: day.day, key: day.day, to: day.day }, ledger.today);
    } else if (month !== null) {
        range = spanLinkOf(month.period, ledger.today);
    }
    const transactions = transactionsSearchOf({
        accounts: filters.accounts,
        ...range,
        type: "expenses",
    });

    return (
        <InspectorPane onClose={onClose} open={open} title={title}>
            {cell === null ? null : (
                <div className="pt-3" data-daybook="evidence">
                    <div className="pb-5">
                        <div className="text-app-figure text-app-ink font-semibold tabular-nums">
                            {fmt.amount(spent)}
                        </div>
                        <div className="text-muted-foreground text-app-label mt-1">
                            {countLine} · {scopeName}
                        </div>
                    </div>
                    {entries.length === 0 ? (
                        <div className="border-app-rule text-muted-foreground text-app-label border-t py-3">
                            {copy.evidence.noExpenses({ date: dateLabel }).value}
                        </div>
                    ) : (
                        <ul className="m-0 list-none p-0">
                            {entries.map((entry) => {
                                const category = categoryName(entry.categoryId) || categoryName(entry.topId);
                                const merchant = entry.note.trim() || category || categoryName(entry.topId);
                                const account =
                                    entry.accountId === null ? "" : (ledger.accounts.get(entry.accountId)?.name ?? "");
                                const { installment } = entry;
                                const meta = [
                                    fmt.date(entry.day),
                                    account,
                                    category,
                                    installment ? installmentLabel(installment) : "",
                                ]
                                    .filter((part) => part !== "")
                                    .join(" · ");
                                const rowLink = {
                                    ...transactionsSearchOf({
                                        accounts: filters.accounts,
                                        ...spanLinkOf(
                                            { days: 1, from: entry.day, key: entry.day, to: entry.day },
                                            ledger.today
                                        ),
                                        type: "expenses",
                                    }),
                                    entry: entry.id,
                                };
                                const content = (
                                    <>
                                        <span
                                            aria-hidden
                                            className="inline-block size-[9px] shrink-0 rounded-full"
                                            style={{ background: categoryColor(entry.topId) }}
                                        />
                                        <span className="min-w-0 flex-1">
                                            <span className="block truncate font-medium">{merchant}</span>
                                            <span className="text-muted-foreground text-app-caption block truncate">
                                                {meta}
                                            </span>
                                        </span>
                                        <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                                            {fmt.entry(entry)}
                                        </span>
                                        <span aria-hidden className="text-muted-foreground shrink-0">
                                            ›
                                        </span>
                                    </>
                                );
                                const linkClass =
                                    "text-app-label focus-visible:outline-app-tint flex min-h-11 items-center gap-2.5 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2";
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
                                                search={rowLink}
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
                    )}
                    <div className="border-app-rule text-app-label flex min-h-11 items-center justify-between gap-3 border-t">
                        <span>{copy.evidence.spentThrough({ date: dateLabel }).value}</span>
                        <span className="font-mono font-medium whitespace-nowrap tabular-nums">
                            {fmt.amount(spentThrough)}
                        </span>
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
