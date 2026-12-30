import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { ChartSpan } from "@/components/ui/chart-motion";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { periodKindOf } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { viewTransition } from "@/lib/motion";

import { useCategoryLabel, useDaybookFormat } from "../overview/format";
import { FIGURE } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { InspectorPane } from "../shell/parts";
import { useFlowFormat } from "./format";
import { spanLinkOf, transactionsSearchOf } from "./links";
import type { TransactionsLinkSearch } from "./links";
import { drillOf, flowEvidence } from "./model";
import type { Drill, FlowEntry, RunningNet } from "./model";
import type { FlowSelection } from "./search";

export const spanLabelOf = (span: Period, fmt: ReturnType<typeof useFlowFormat>) =>
    periodKindOf(span.key) === "month"
        ? `${fmt.month(span.key.slice(0, 7))} ${span.key.slice(0, 4)}`
        : fmt.spanName(span);

export const entriesLabelOf = (copy: ReturnType<typeof useIntlayer<"dashboard-insights-flow">>) => (count: number) =>
    count === 1 ? copy.entries.one.value : copy.entries.many({ count: String(count) }).value;

export function OpenTransactionsButton({ search }: { search: TransactionsLinkSearch }) {
    const copy = useIntlayer("dashboard-insights-flow");
    return (
        <Button
            nativeButton={false}
            render={<Link search={search} to="/transactions" viewTransition={viewTransition("push-left")} />}
            type="button"
            variant="outline"
        >
            {copy.openTransactions}
        </Button>
    );
}

export interface EntryListProps {
    categoryColor: (categoryId: string | null) => string;
    entries: readonly FlowEntry[];
    searchOf: (entry: FlowEntry) => TransactionsLinkSearch & { entry?: string };
}

/** Evidence entries: each row opens the entry in Transactions with the same scope. */
export function EntryList({ categoryColor, entries, searchOf }: EntryListProps) {
    const { ledger } = useDashboard();
    const fmt = useFlowFormat(ledger);
    const categoryLabel = useCategoryLabel();
    const installmentLabel = useInstallmentLabel();
    const linkClass =
        "focus-visible:outline-app-tint flex min-h-11 items-center gap-2.5 py-2 outline-none focus-visible:outline-2 focus-visible:outline-offset-2";
    return (
        <ul className="m-0 list-none p-0">
            {entries.map((entry) => {
                const account = entry.accountId === null ? "" : (ledger.accounts.get(entry.accountId)?.name ?? "");
                const category = categoryLabel(entry.topId);
                const { installment } = entry;
                const meta = [fmt.date(entry.day), account, category, installment ? installmentLabel(installment) : ""]
                    .filter((part) => part !== "")
                    .join(" · ");
                const content = (
                    <>
                        <span
                            aria-hidden
                            className="inline-block size-[9px] shrink-0 rounded-full"
                            style={{ background: categoryColor(entry.topId) }}
                        />
                        <span className="min-w-0 flex-1">
                            <span className="text-app-label block truncate font-medium">{entry.merchant}</span>
                            <span className="text-muted-foreground text-app-caption block truncate">{meta}</span>
                        </span>
                        <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                            {fmt.entry(entry)}
                        </span>
                        <Glyph className="text-muted-foreground shrink-0" icon={ArrowRight01Icon} size={14} />
                    </>
                );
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

function EmptyDetails({ action, body, title }: { action: ReactNode; body: string; title: string }) {
    return (
        <div className="pt-3">
            <Empty className="py-10">
                <EmptyHeader>
                    <EmptyTitle className="text-app-body text-app-ink font-medium">{title}</EmptyTitle>
                    <EmptyDescription className="text-app-label text-app-muted max-w-96">{body}</EmptyDescription>
                </EmptyHeader>
                <EmptyContent className="mt-0 flex-row flex-wrap justify-center">{action}</EmptyContent>
            </Empty>
        </div>
    );
}

function scopeNameOf(accounts: readonly string[], accountName: (id: string) => string, allAccounts: string) {
    const names = accounts.map(accountName).filter((name) => name !== "");
    return names.length === 0 ? allAccounts : names.join(", ");
}

function FlowEvidence({
    flow,
    span,
    kind,
    daily = false,
}: {
    flow: RunningNet;
    span: Period;
    kind: "income" | "spent" | "other";
    daily?: boolean;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useFlowFormat(ledger);
    const categoryColor = useCategoryColors();
    const { accounts } = filters;
    const { entries, amount, category } = flowEvidence(ledger, { accounts }, span, kind, flow);
    const scopeName = scopeNameOf(accounts, (id) => ledger.accounts.get(id)?.name ?? "", copy.allAccounts.value);
    const countLine = kind === "income" ? null : entriesLabelOf(copy)(entries.length);
    const label = kind === "income" ? copy.hub.income : copy.hub.spent;
    const transactions = transactionsSearchOf({
        accounts,
        ...spanLinkOf(span, ledger.today),
        category,
        type: kind === "income" ? "income" : "expenses",
    });
    return (
        <div className="pt-3" data-flow-panel="in">
            <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>{fmt.amount(amount)}</div>
            <div className="text-muted-foreground text-app-label mt-1">
                {daily ? label : spanLabelOf(span, fmt)}
                {countLine ? ` · ${countLine}` : null} · {scopeName}
            </div>
            {entries.length > 0 ? (
                <section className="mt-4">
                    <h3 className="text-app-title font-semibold">{copy.evidence.entries}</h3>
                    <EntryList
                        categoryColor={categoryColor}
                        entries={entries.toSorted((a, b) => b.at - a.at)}
                        searchOf={(entry) => ({ ...transactions, entry: entry.id })}
                    />
                    <div className="border-app-rule mt-4 border-t pt-4">
                        <OpenTransactionsButton search={transactions} />
                    </div>
                </section>
            ) : null}
        </div>
    );
}

function DayEvidence({ day, flow, incomeTracking }: { day: string; flow: RunningNet; incomeTracking: boolean }) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useFlowFormat(ledger);
    const point = flow.days.find((each) => each.day === day);
    if (!point) {
        return null;
    }
    const span: Period = { days: 1, from: day, key: day, to: day };
    const deposit = incomeTracking && point.deposit !== null;
    return (
        <>
            {deposit ? <FlowEvidence daily flow={flow} span={span} kind="income" /> : null}
            {point.entries.length > 0 ? <FlowEvidence daily flow={flow} span={span} kind="spent" /> : null}
            {!deposit && point.entries.length === 0 ? (
                <div className="text-muted-foreground text-app-label py-3">
                    {copy.noExpenses({ date: fmt.date(day) }).value}
                </div>
            ) : null}
            <div className="border-app-rule text-app-label mt-2 flex min-h-11 items-center justify-between gap-3 border-t">
                <span>{copy.spentThrough({ date: fmt.date(day) }).value}</span>
                <span className={`${FIGURE} font-medium whitespace-nowrap`}>{fmt.amount(point.cumulativeSpent)}</span>
            </div>
        </>
    );
}

function CategoryEvidence({
    categoryId,
    onClose,
    onOpenDrill,
}: {
    categoryId: string;
    onClose: () => void;
    onOpenDrill: (categoryId: string, merchant?: string | null) => void;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useFlowFormat(ledger);
    const categoryColor = useCategoryColors();
    const categoryLabel = useCategoryLabel();
    const { accounts, span } = filters;
    const scope = { accounts };
    const kind = periodKindOf(span.key) ?? "month";
    const category = ledger.categories.get(categoryId);
    const name = categoryLabel(categoryId);
    const budgeted = accounts.length === 0 && kind === "month";
    const drill: Drill | null = category ? drillOf(ledger, span, scope, categoryId, budgeted) : null;
    if (!category || drill === null) {
        return (
            <EmptyDetails
                action={
                    <Button onClick={onClose} size="sm" type="button" variant="outline">
                        {copy.closeDetails}
                    </Button>
                }
                body={copy.unavailableLine.value}
                title={copy.unavailableTitle.value}
            />
        );
    }
    if (drill.spent === 0) {
        return (
            <EmptyDetails
                action={
                    <Button onClick={onClose} size="sm" type="button" variant="outline">
                        {copy.closeDetails}
                    </Button>
                }
                body={copy.drill.empty({ category: name, span: fmt.spanName(span) }).value}
                title={copy.drill.emptyTitle({ category: name }).value}
            />
        );
    }
    const color = categoryColor(categoryId);
    const transactions = transactionsSearchOf({
        accounts,
        ...spanLinkOf(span, ledger.today),
        category: categoryId,
        type: "expenses",
    });
    const entries = [...drill.entries].toSorted((a, b) => b.at - a.at);
    return (
        <div className="pt-3" data-flow-panel="in">
            <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>{fmt.amount(drill.spent)}</div>
            <div className="text-muted-foreground text-app-label mt-1">
                {spanLabelOf(span, fmt)} · {entriesLabelOf(copy)(entries.length)}
            </div>
            <section className="mt-5">
                <div className="flex min-h-8 items-center justify-between gap-3">
                    <h3 className="text-app-title font-semibold">{copy.evidence.merchants}</h3>
                    <Button
                        className="text-app-label h-7 px-2 font-normal"
                        data-flow-opener={categoryId}
                        onClick={() => onOpenDrill(categoryId)}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.viewMerchants}
                    </Button>
                </div>
                <ul className="m-0 list-none p-0">
                    {drill.merchants.map((merchant) => (
                        <li className="border-app-rule border-b last:border-b-0" key={merchant.key}>
                            <button
                                className="focus-visible:outline-app-tint hover:bg-app-hover flex min-h-11 w-full items-center gap-3 px-1 py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                                onClick={() => onOpenDrill(categoryId, merchant.name)}
                                type="button"
                            >
                                <span
                                    aria-hidden
                                    className="inline-block size-[9px] shrink-0 rounded-full"
                                    style={{ background: color }}
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="text-app-label block truncate font-medium">{merchant.name}</span>
                                    <span className="text-muted-foreground text-app-caption block">
                                        {entriesLabelOf(copy)(merchant.count)}
                                    </span>
                                </span>
                                <span className="bg-app-fill h-[7px] w-16 shrink-0 overflow-hidden rounded-[2px]">
                                    <ChartSpan
                                        value={Math.min(Math.max(merchant.share, 0), 1) * 100}
                                        className="block h-full rounded-[2px]"
                                        style={{
                                            background: color,
                                        }}
                                    />
                                </span>
                                <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                                    {fmt.amount(merchant.amount)}
                                </span>
                                <Glyph className="text-muted-foreground shrink-0" icon={ArrowRight01Icon} size={14} />
                            </button>
                        </li>
                    ))}
                </ul>
            </section>
            <section className="mt-5">
                <h3 className="text-app-title font-semibold">{copy.evidence.entries}</h3>
                <EntryList
                    categoryColor={categoryColor}
                    entries={entries}
                    searchOf={(entry) => ({ ...transactions, entry: entry.id })}
                />
            </section>
            <div className="border-app-rule mt-4 flex flex-wrap items-center gap-2 border-t pt-4 pb-2">
                <OpenTransactionsButton search={transactions} />
            </div>
        </div>
    );
}

export interface FlowInspectorProps {
    incomeTracking: boolean;
    flow: RunningNet;
    onClose: () => void;
    onOpenDrill: (categoryId: string, merchant?: string | null) => void;
    selection: FlowSelection | null;
}

/** The selected day or category evidence: docked at xl, a sheet below it, a drawer on phones. */
export function FlowInspector({ flow, incomeTracking, onClose, onOpenDrill, selection }: FlowInspectorProps) {
    const { ledger, filters } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const categoryLabel = useCategoryLabel();
    const dayFmt = useDaybookFormat();
    let title = "";
    let body: ReactNode = null;
    switch (selection?.kind) {
        case "bar": {
            title = selection.bar === "other" ? copy.everythingElse.value : copy.hub[selection.bar].value;
            body = <FlowEvidence flow={flow} span={filters.span} kind={selection.bar} />;
            break;
        }
        case "day": {
            title = dayFmt.longDay(selection.day);
            body = <DayEvidence day={selection.day} flow={flow} incomeTracking={incomeTracking} key={selection.day} />;
            break;
        }
        case "category": {
            const category = ledger.categories.get(selection.categoryId);
            title = category ? categoryLabel(selection.categoryId) : copy.unavailableTitle.value;
            body = (
                <CategoryEvidence
                    categoryId={selection.categoryId}
                    key={selection.categoryId}
                    onClose={onClose}
                    onOpenDrill={onOpenDrill}
                />
            );
            break;
        }
        default: {
            break;
        }
    }
    return (
        <InspectorPane onClose={onClose} open={selection !== null} title={title}>
            {body}
        </InspectorPane>
    );
}
