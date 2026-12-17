import { useHotkeys } from "@tanstack/react-hotkeys";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { useCategoryName } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { NO_TAG } from "@/components/dashboard/transactions/options";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { UNCATEGORIZED_ID, round } from "@/lib/dashboard-series-ledger";
import type { LedgerRow } from "@/lib/dashboard-series-ledger";
import type { Period } from "@/lib/dashboard-series-period";
import { periodKindOf } from "@/lib/dashboard-series-period";
import { useTagBooks } from "@/lib/ledger-db";
import { viewTransition } from "@/lib/motion";

import { spanLinkOf, transactionsSearchOf } from "../flow/links";
import { useInsightsFormat } from "../format";
import { FIGURE, stepStyle } from "../parts";
import { HeadlineFigure } from "../shell/headline";
import { InspectorPane } from "../shell/parts";
import { UNTAGGED_ID, selectionFlows } from "./model";
import type { Flow } from "./model";
import type { Dimension, Metric } from "./options";
import type { RankSeries } from "./ranks";

const SHOWN_MERCHANTS = 4;
const SHOWN_ENTRIES = 5;

const transactionTypeOf = (metric: Metric) => {
    if (metric === "spent") {
        return "expenses";
    }
    if (metric === "income") {
        return "income";
    }
    return "all";
};

function BreakdownKeys({ onClose, onStep }: { onClose: () => void; onStep: (by: 1 | -1) => void }) {
    useHotkeys(
        [
            { callback: onClose, hotkey: "Escape", options: { ignoreInputs: true } },
            { callback: () => onStep(1), hotkey: "J" },
            { callback: () => onStep(-1), hotkey: "K" },
        ],
        { ignoreDefaultPrevented: true }
    );
    return null;
}

interface TransactionSelection {
    category?: string | null;
    merchants?: readonly string[] | null;
    tags?: string | null;
}

function transactionSelection(
    dimension: Dimension,
    row: RankSeries,
    flows: readonly Flow[],
    category: string | null
): TransactionSelection {
    if (dimension === "merchant") {
        const unnamedMerchant =
            row.id.startsWith(`${UNCATEGORIZED_ID}:`) || flows.some(({ row: entry }) => entry.note.trim() === "");
        if (unnamedMerchant) {
            return { category: category ?? row.categoryId };
        }
        return {
            category,
            merchants: [...new Set(flows.map(({ row: entry }) => entry.note.trim()).filter((name) => name !== ""))],
        };
    }
    if (dimension === "tag") {
        return { category, tags: row.id === UNTAGGED_ID ? NO_TAG : row.id };
    }
    if (dimension === "category") {
        return { category: row.id };
    }
    return { category: row.categoryId };
}

interface BreakdownEvidenceProps {
    color: string;
    dimension: Dimension;
    metric: Metric;
    row: RankSeries;
    span: Period;
}

function BreakdownEvidence({ color, dimension, metric, row, span }: BreakdownEvidenceProps) {
    const { filters, ledger } = useDashboard();
    const tags = useTagBooks();
    const categoryName = useCategoryName();
    const copy = useIntlayer("dashboard-insights-breakdown");
    const fmt = useInsightsFormat(ledger);
    const { accounts, category } = filters;
    const scope = { accounts };
    const last = ledger.today < span.to ? ledger.today : span.to;
    const query = { category, dimension, metric };
    const flows = selectionFlows(ledger, scope, span.from, last, query, tags, row.id);
    const current = round(
        ledger,
        flows.reduce((all, { value }) => all + value, 0)
    );
    const count = new Set(flows.map(({ row: entry }) => entry.id)).size;
    const amount = (value: number) => (metric === "net" ? fmt.signed(value) : fmt.amount(value));
    const entriesLabel = (value: number) =>
        value === 1 ? copy.panel.entryOne.value : copy.panel.entryMany({ count: String(value) }).value;
    const entryLabel = entriesLabel(count);
    const entryNameOf = (entry: LedgerRow) => {
        const note = entry.note.trim();
        if (note !== "") {
            return note;
        }
        const top = ledger.categories.get(entry.topId);
        return top ? categoryName(top) : copy.table.untagged.value;
    };
    const merchantTotals = new Map<string, { id: string; ids: Set<string>; name: string; total: number }>();
    for (const { row: entry, value } of flows) {
        const name = entryNameOf(entry);
        const known = merchantTotals.get(name);
        if (known === undefined) {
            merchantTotals.set(name, { id: name, ids: new Set([entry.id]), name, total: value });
        } else {
            known.total += value;
            known.ids.add(entry.id);
        }
    }
    const rankedMerchants = [...merchantTotals.values()]
        .toSorted((a, b) => Math.abs(b.total) - Math.abs(a.total))
        .slice(0, SHOWN_MERCHANTS);
    const merchantMax = Math.max(...rankedMerchants.map((merchant) => Math.abs(merchant.total)), 0);
    const merchants = rankedMerchants.map((merchant) => ({
        amount: amount(merchant.total),
        count: merchant.ids.size,
        id: merchant.id,
        name: merchant.name,
        width: merchantMax === 0 ? 0 : Math.abs(merchant.total) / merchantMax,
    }));
    const entries = flows
        .toSorted((a, b) => b.row.at - a.row.at)
        .slice(0, SHOWN_ENTRIES)
        .map(({ row: entry, value }) => {
            const account = entry.accountId === null ? "" : (ledger.accounts.get(entry.accountId)?.name ?? "");
            return {
                account,
                amount: metric === "net" ? fmt.signed(value) : fmt.amount(value),
                day: entry.day,
                id: entry.id,
                name: entryNameOf(entry),
            };
        });
    const spanLabel =
        periodKindOf(span.key) === "month"
            ? `${fmt.month(span.key.slice(0, 7))} ${span.key.slice(0, 4)}`
            : fmt.spanName(span);
    let versusTone = "text-muted-foreground";
    if (row.versus !== null && row.versus > 0) {
        versusTone = "text-app-spend";
    } else if (row.versus !== null && row.versus < 0) {
        versusTone = "text-app-income";
    }
    const selection = transactionSelection(dimension, row, flows, category);
    const transactions = transactionsSearchOf({
        accounts,
        ...spanLinkOf(span, ledger.today),
        ...selection,
        type: transactionTypeOf(metric),
    });
    const actions = (
        <Button
            className="h-8"
            nativeButton={false}
            render={<Link search={transactions} to="/transactions" viewTransition={viewTransition("push-left")} />}
            size="sm"
            type="button"
            variant="outline"
        >
            {copy.panel.openInTransactions}
        </Button>
    );
    return (
        <>
            <div className="pt-3">
                <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>{amount(current)}</div>
                <p className="text-muted-foreground text-app-caption mt-1 leading-4">
                    {spanLabel} · {entryLabel}
                </p>
                {span.key !== filters.span.key || row.versus === null ? null : (
                    <p className="text-app-caption mt-2 leading-4">
                        <HeadlineFigure className={versusTone}>{fmt.signed(row.versus)}</HeadlineFigure>{" "}
                        <span className="text-muted-foreground">{copy.panel.vsUsual}</span>
                    </p>
                )}
            </div>
            {merchants.length === 0 ? null : (
                <section className="mt-5">
                    <h3 className="text-app-title font-semibold">{copy.panel.merchants}</h3>
                    <ul className="m-0 mt-1 list-none p-0">
                        {merchants.map((merchant) => (
                            <li
                                className="border-app-rule flex min-h-12 items-center gap-3 border-b py-2 last:border-b-0"
                                key={merchant.id}
                            >
                                <span className="w-20 min-w-0 shrink-0">
                                    <span
                                        className="text-app-label line-clamp-2 font-medium wrap-anywhere"
                                        title={merchant.name}
                                    >
                                        {merchant.name}
                                    </span>
                                    <span className="text-muted-foreground text-app-caption block">
                                        {entriesLabel(merchant.count)}
                                    </span>
                                </span>
                                <span
                                    aria-hidden
                                    className="bg-app-fill h-[7px] min-w-0 flex-1 overflow-hidden rounded-[2px]"
                                >
                                    <span
                                        className="block h-full rounded-[2px]"
                                        style={{
                                            background: color,
                                            width: `${Math.min(Math.max(merchant.width, 0), 1) * 100}%`,
                                        }}
                                    />
                                </span>
                                <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                                    {merchant.amount}
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>
            )}
            <section className="mt-5">
                <h3 className="text-app-title font-semibold">{copy.panel.entriesTitle}</h3>
                {entries.length === 0 ? (
                    <p className="text-muted-foreground text-app-label mt-1">{copy.panel.noEntries}</p>
                ) : (
                    <ul className="m-0 mt-1 list-none p-0">
                        {entries.map((entry) => (
                            <li
                                className="border-app-rule text-app-label flex min-h-11 items-center gap-3 border-b last:border-b-0"
                                key={entry.id}
                            >
                                <span
                                    aria-hidden
                                    className="size-2.5 shrink-0 rounded-full"
                                    style={{ background: color }}
                                />
                                <span className="min-w-0 flex-1">
                                    <span className="block truncate font-medium">{entry.name}</span>
                                    <span className="text-muted-foreground text-app-caption block truncate">
                                        {fmt.date(entry.day)}
                                        {entry.account === "" ? "" : ` · ${entry.account}`}
                                    </span>
                                </span>
                                <span className={`${FIGURE} shrink-0 whitespace-nowrap`}>{entry.amount}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </section>
            <div className="border-app-rule mt-4 flex flex-wrap items-center gap-2 border-t pt-4 pb-2">{actions}</div>
        </>
    );
}

interface BreakdownInspectorProps {
    colorOf: (row: RankSeries) => string;
    dimension: Dimension;
    label: string | null;
    metric: Metric;
    onClose: () => void;
    onStep: (by: 1 | -1) => void;
    row: RankSeries | null;
    span: Period;
    selectedId: string | null;
    step?: "next" | "prev";
}

/** The selected breakdown line in full: docked beside the chart at xl, a sheet below that, a drawer on phones. */
export function BreakdownInspector({
    colorOf,
    dimension,
    label,
    metric,
    onClose,
    onStep,
    row,
    selectedId,
    span,
    step,
}: BreakdownInspectorProps) {
    const copy = useIntlayer("dashboard-insights-breakdown");
    const title = label ?? (selectedId === null ? "" : copy.empty.unavailableTitle.value);
    return (
        <InspectorPane onClose={onClose} open={selectedId !== null} title={title}>
            {selectedId === null ? null : (
                <>
                    <BreakdownKeys onClose={onClose} onStep={onStep} />
                    {row === null ? (
                        <div
                            className="app-step-in pt-3"
                            data-step={step ?? "next"}
                            key={`missing:${selectedId}:${step ?? "still"}`}
                            style={stepStyle(0)}
                        >
                            <Empty className="py-10">
                                <EmptyHeader>
                                    <EmptyTitle className="text-app-body text-app-ink font-medium">
                                        {copy.empty.unavailableTitle}
                                    </EmptyTitle>
                                    <EmptyDescription className="text-app-label text-app-muted max-w-96">
                                        {copy.empty.unavailableLine}
                                    </EmptyDescription>
                                </EmptyHeader>
                                <EmptyContent className="mt-0 flex-row flex-wrap justify-center">
                                    <Button onClick={onClose} size="sm" type="button" variant="outline">
                                        {copy.panel.closeDetails}
                                    </Button>
                                </EmptyContent>
                            </Empty>
                        </div>
                    ) : (
                        <div
                            className="app-step-in"
                            data-step={step ?? "next"}
                            key={`${row.id}:${step ?? "still"}`}
                            style={stepStyle(0)}
                        >
                            <BreakdownEvidence
                                color={colorOf(row)}
                                dimension={dimension}
                                metric={metric}
                                row={row}
                                span={span}
                            />
                        </div>
                    )}
                </>
            )}
        </InspectorPane>
    );
}
