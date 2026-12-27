import { Link } from "@tanstack/react-router";
import { useContext } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { titled } from "@/components/dashboard/home/format";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { LedgerSettingsContext } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import { useInsightsFormat } from "../format";
import { useCategoryLabel } from "../overview/format";
import { FIGURE } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { CategoryDot, InspectorPane } from "../shell/parts";
import { monthEvidenceOf } from "./model";
import type { Measure } from "./options";

const SHOWN_ENTRIES = 5;
const ENTRY_DOT = 9;

const transactionTypeOf = (measure: Measure) => {
    if (measure === "income") {
        return "income";
    }
    if (measure === "spent") {
        return "expenses";
    }
    return "all";
};

/** The selected month's totals, top spending categories and latest entries, scoped to the month. */
export function YearEvidence({
    measure,
    onClose,
    selected,
}: {
    measure: Measure;
    onClose: () => void;
    selected: string | null;
}) {
    const { filters, ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const { locale } = useLocale();
    const copy = useIntlayer("dashboard-insights-year");
    const fmt = useInsightsFormat(ledger);
    const categoryName = useCategoryLabel();
    const categoryColor = useCategoryColors();
    const installmentLabel = useInstallmentLabel();

    const evidence =
        selected === null ? null : monthEvidenceOf(ledger, { accounts: filters.accounts }, selected, measure);
    const title = selected === null ? "" : titled(fmt.longMonth(`${selected}-15`), locale);
    const scopeNames = filters.accounts.map((id) => ledger.accounts.get(id)?.name ?? "").filter((name) => name !== "");
    const scopeName = scopeNames.length === 0 ? copy.evidence.allAccounts.value : scopeNames.join(", ");
    const transactions =
        evidence === null
            ? null
            : transactionsSearchOf({
                  accounts: filters.accounts,
                  ...spanLinkOf(evidence.period, ledger.today),
                  type: transactionTypeOf(measure),
              });
    const stats =
        evidence === null || !incomeTracking
            ? []
            : [
                  { id: "income", label: copy.table.income.value, value: evidence.income },
                  { id: "spent", label: copy.table.spent.value, value: evidence.spent },
                  { id: "kept", label: copy.table.kept.value, value: evidence.kept },
              ].filter((stat) => stat.id !== measure);
    let primary = evidence?.spent ?? 0;
    if (evidence !== null) {
        if (measure === "kept") {
            primary = evidence.kept;
        } else if (measure === "income") {
            primary = evidence.income;
        }
    }

    return (
        <InspectorPane onClose={onClose} open={selected !== null && evidence !== null} title={title}>
            {evidence === null || transactions === null ? null : (
                <div className="pt-3" data-year="evidence" key={selected}>
                    <div className="pb-5">
                        <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>{fmt.whole(primary)}</div>
                        <div className="text-muted-foreground text-app-label mt-1">
                            {copy.evidence.subtitle({ measure: copy.measure[measure].value, scope: scopeName }).value}
                        </div>
                    </div>
                    {stats.length === 0 ? null : (
                        <dl className="m-0">
                            {stats.map((stat) => (
                                <div
                                    className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b"
                                    key={stat.id}
                                >
                                    <dt className="text-app-label">{stat.label}</dt>
                                    <dd className={`${FIGURE} m-0 font-medium whitespace-nowrap`}>
                                        {fmt.whole(stat.value)}
                                    </dd>
                                </div>
                            ))}
                        </dl>
                    )}
                    {evidence.categories.length === 0 ? null : (
                        <section className="mt-5">
                            <h3 className="text-app-title font-semibold">{copy.evidence.categories}</h3>
                            <ul className="m-0 mt-1 list-none p-0">
                                {evidence.categories.map((category) => (
                                    <li
                                        className="border-app-rule text-app-label flex min-h-11 items-center gap-2.5 border-b last:border-b-0"
                                        key={category.id}
                                    >
                                        <CategoryDot color={categoryColor(category.id)} />
                                        <span className="min-w-0 flex-1 truncate">{categoryName(category.id)}</span>
                                        <span className={`${FIGURE} shrink-0 font-medium whitespace-nowrap`}>
                                            {fmt.whole(category.amount)}
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    )}
                    <section className="mt-5">
                        <h3 className="text-app-title font-semibold">{copy.evidence.entries}</h3>
                        {evidence.entries.length === 0 ? (
                            <p className="text-muted-foreground text-app-label mt-1">
                                {copy.evidence.noEntries({ month: title }).value}
                            </p>
                        ) : (
                            <ul className="m-0 mt-1 list-none p-0">
                                {evidence.entries.slice(0, SHOWN_ENTRIES).map((entry) => {
                                    const merchant =
                                        entry.note.trim() ||
                                        categoryName(entry.categoryId) ||
                                        categoryName(entry.topId);
                                    const account =
                                        entry.accountId === null
                                            ? ""
                                            : (ledger.accounts.get(entry.accountId)?.name ?? "");
                                    const { installment } = entry;
                                    const meta = [
                                        fmt.date(entry.day),
                                        account,
                                        installment ? installmentLabel(installment) : "",
                                    ]
                                        .filter((part) => part !== "")
                                        .join(" · ");
                                    const content = (
                                        <>
                                            <span
                                                aria-hidden
                                                className="shrink-0 rounded-full"
                                                style={{
                                                    background: categoryColor(entry.topId),
                                                    height: ENTRY_DOT,
                                                    width: ENTRY_DOT,
                                                }}
                                            />
                                            <span className="min-w-0 flex-1">
                                                <span className="block truncate font-medium">{merchant}</span>
                                                <span className="text-muted-foreground text-app-caption block truncate">
                                                    {meta}
                                                </span>
                                            </span>
                                            <span className={`${FIGURE} shrink-0 whitespace-nowrap`}>
                                                {fmt.entry(entry)}
                                            </span>
                                            <span aria-hidden className="text-muted-foreground shrink-0">
                                                ›
                                            </span>
                                        </>
                                    );
                                    const linkClass =
                                        "focus-visible:outline-app-tint flex min-h-12 items-center gap-2.5 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2";
                                    return (
                                        <li className="border-app-rule border-b last:border-b-0" key={entry.key}>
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
                                                    search={{ ...transactions, entry: entry.id }}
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
                    </section>
                    {/* Kept nets income against spending; no Transactions filter matches it without transfers. */}
                    {measure === "kept" ? null : (
                        <div className="border-app-rule mt-5 border-t pt-4 pb-2">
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
