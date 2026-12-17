import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { Fragment, useContext } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { periodKindOf } from "@/lib/dashboard-series-period";
import { LedgerSettingsContext } from "@/lib/ledger-settings";

import { useInsightsFormat } from "../format";
import { useCategoryLabel } from "../overview/format";
import { FIGURE } from "../parts";
import { useCategoryColors } from "../shell/colors";
import { Headline, HeadlineFigure } from "../shell/headline";
import { InspectorPane, SectionHeader } from "../shell/parts";
import { HistoryLine } from "./history";
import { entriesLabelOf, EntryList, OpenTransactionsButton, spanLabelOf } from "./inspector";
import { spanLinkOf, transactionsSearchOf } from "./links";
import { categoryHistoryOf, drillOf } from "./model";
import type { Drill as DrillModel, DrillMerchant } from "./model";

const MARK = "\uE000";
const token = (slot: string) => `${MARK}${slot}${MARK}`;
const figure = (value: string) => <HeadlineFigure>{value}</HeadlineFigure>;

function marked(template: string, nodes: Record<string, ReactNode>): ReactNode {
    const keys = Object.keys(nodes);
    if (keys.length === 0) {
        return template;
    }
    const pattern = new RegExp(`(${keys.join("|")})`, "u");
    return template
        .split(pattern)
        .filter((part) => part !== "")
        .map((part, index) => {
            const node = nodes[part];
            return node === undefined ? part : <Fragment key={index}>{node}</Fragment>;
        });
}

function useDrill(categoryId: string) {
    const { filters, ledger } = useDashboard();
    const categoryColor = useCategoryColors();
    const categoryLabel = useCategoryLabel();
    const { accounts, span } = filters;
    return {
        color: categoryColor(categoryId),
        drill: drillOf(
            ledger,
            span,
            { accounts },
            categoryId,
            accounts.length === 0 && (periodKindOf(span.key) ?? "month") === "month"
        ),
        name: ledger.categories.has(categoryId) ? categoryLabel(categoryId) : "",
        span,
    };
}

function DrillLead({ drill, name }: { drill: DrillModel; name: string }) {
    const { ledger } = useDashboard();
    const { incomeTracking } = useContext(LedgerSettingsContext);
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const amount = token("amount");
    const percent = token("percent");
    const title =
        incomeTracking && drill.ofIncome !== null
            ? marked(copy.drill.tookPay({ category: name, percent }).value, {
                  [percent]: figure(fmt.share(drill.ofIncome)),
              })
            : marked(copy.drill.spentOn({ amount, category: name }).value, {
                  [amount]: figure(fmt.whole(drill.spent)),
              });
    const count = token("count");
    const base =
        drill.entries.length === 1
            ? marked(copy.drill.supportOne({ amount }).value, { [amount]: figure(fmt.whole(drill.spent)) })
            : marked(copy.drill.supportMany({ amount, count }).value, {
                  [amount]: figure(fmt.whole(drill.spent)),
                  [count]: figure(String(drill.entries.length)),
              });
    let compare: ReactNode = null;
    if (drill.versus !== null) {
        const delta = token("delta");
        if (drill.versus.amount > 0) {
            compare = marked(copy.drill.moreThan({ delta, period: fmt.spanShort(drill.prior) }).value, {
                [delta]: figure(fmt.whole(Math.abs(drill.versus.amount))),
            });
        } else if (drill.versus.amount < 0) {
            compare = marked(copy.drill.lessThan({ delta, period: fmt.spanShort(drill.prior) }).value, {
                [delta]: figure(fmt.whole(Math.abs(drill.versus.amount))),
            });
        } else {
            compare = copy.drill.sameAs({ period: fmt.spanShort(drill.prior) });
        }
    }
    return (
        <Headline
            support={
                <>
                    {base}
                    {compare === null ? null : <> {compare}</>}
                </>
            }
            title={title}
        />
    );
}

function shareTint(color: string, index: number) {
    if (index === 0) {
        return color;
    }
    return `color-mix(in oklab, ${color} ${Math.max(48, 83 - index * 18)}%, var(--color-app-ink))`;
}

function MerchantBars({
    color,
    drill,
    name,
    onSelectMerchant,
    selectedName,
}: {
    color: string;
    drill: DrillModel;
    name: string;
    onSelectMerchant: (name: string) => void;
    selectedName: string | null;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const entriesLabel = entriesLabelOf(copy);
    return (
        <section className="mt-2 min-w-0">
            <SectionHeader
                action={
                    <span className={`${FIGURE} text-muted-foreground text-app-label`}>{fmt.amount(drill.spent)}</span>
                }
                title={copy.drill.byMerchant({ category: name }).value}
            />
            <div aria-hidden className="mt-3 mb-2 flex h-12 gap-0.5 overflow-hidden rounded-[2px]">
                {drill.merchants.map((merchant, index) => (
                    <span
                        className="h-full"
                        key={merchant.key}
                        style={{
                            background: shareTint(color, index),
                            minWidth: merchant.share > 0 ? 2 : 0,
                            width: `${Math.max(merchant.share, 0) * 100}%`,
                        }}
                    />
                ))}
            </div>
            <ul className="m-0 list-none p-0">
                {drill.merchants.map((merchant) => {
                    const selected = selectedName === merchant.name;
                    return (
                        <li key={merchant.key}>
                            <button
                                aria-pressed={selected}
                                className="focus-visible:outline-app-tint hover:bg-app-hover data-[inspected]:bg-app-fill flex min-h-12 w-full items-center gap-3 rounded-none px-0 py-2 text-left outline-none focus-visible:outline-2 focus-visible:outline-offset-2"
                                data-inspected={selected ? "" : undefined}
                                onClick={() => onSelectMerchant(merchant.name)}
                                type="button"
                            >
                                <span className="w-24 min-w-0 shrink-0">
                                    <span className="text-app-label block truncate font-medium" title={merchant.name}>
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
                                            background: shareTint(color, 0),
                                            width: `${Math.min(Math.max(merchant.share, 0), 1) * 100}%`,
                                        }}
                                    />
                                </span>
                                <span className={`${FIGURE} text-app-label shrink-0 font-medium whitespace-nowrap`}>
                                    {fmt.amount(merchant.amount)}
                                </span>
                                <Glyph className="text-muted-foreground shrink-0" icon={ArrowRight01Icon} size={14} />
                            </button>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

function DrillHistory({ categoryId, color, name }: { categoryId: string; color: string; name: string }) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const { accounts, span } = filters;
    const history = categoryHistoryOf(ledger, span, { accounts }, categoryId, 5);
    const points = history.months.map((period, index) => ({
        label: fmt.spanTick(period),
        value: history.values[index] ?? 0,
    }));
    const rows = history.rows.filter((row) => row.id !== categoryId);
    return (
        <section className="mt-6 min-w-0">
            <SectionHeader
                action={<span className="text-muted-foreground text-app-label font-normal">{copy.history.period}</span>}
                title={copy.history.title({ category: name }).value}
            />
            <HistoryLine
                color={color}
                formatAmount={fmt.amount}
                label={copy.history.title({ category: name }).value}
                points={points}
            />
            <div className="border-app-rule mt-3 min-w-0 overflow-x-auto border-t pt-2">
                <div className="text-app-label grid min-w-[420px] grid-cols-[minmax(0,1.7fr)_repeat(5,minmax(0,1fr))] gap-2 py-2">
                    <span>{name}</span>
                    {history.months.map((period) => (
                        <span className="text-muted-foreground text-right" key={period.key}>
                            {fmt.spanTick(period)}
                        </span>
                    ))}
                </div>
                {rows.map((row) => (
                    <div
                        className="text-app-label border-app-rule grid min-h-9 grid-cols-[minmax(0,1.7fr)_repeat(5,minmax(0,1fr))] items-center gap-2 border-t py-1.5"
                        key={row.id}
                    >
                        <span className="truncate">{row.name}</span>
                        {row.values.map((value, index) => (
                            <span className={`${FIGURE} text-right whitespace-nowrap`} key={index}>
                                {fmt.amount(value)}
                            </span>
                        ))}
                    </div>
                ))}
                <div className="text-app-label border-app-rule grid min-h-9 grid-cols-[minmax(0,1.7fr)_repeat(5,minmax(0,1fr))] items-center gap-2 border-t py-1.5 font-semibold">
                    <span>{copy.total}</span>
                    {history.values.map((value, index) => (
                        <span className={`${FIGURE} text-right whitespace-nowrap`} key={index}>
                            {fmt.amount(value)}
                        </span>
                    ))}
                </div>
            </div>
        </section>
    );
}

function MerchantInspector({
    categoryId,
    categoryName,
    merchant,
    onBack,
    onClose,
}: {
    categoryId: string;
    categoryName: string;
    merchant: DrillMerchant | null;
    onBack: () => void;
    onClose: () => void;
}) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const categoryColor = useCategoryColors();
    const { accounts, span } = filters;
    const color = categoryColor(categoryId);
    const entriesLabel = entriesLabelOf(copy);
    const transactions =
        merchant === null
            ? null
            : transactionsSearchOf({
                  accounts,
                  ...spanLinkOf(span, ledger.today),
                  category: categoryId,
                  merchants: merchant.raws,
                  type: "expenses",
              });
    const entries = merchant?.entries.toSorted((a, b) => b.at - a.at) ?? [];
    return (
        <InspectorPane onClose={onClose} open={merchant !== null} title={merchant?.name ?? ""}>
            {merchant === null || transactions === null ? null : (
                <div className="pt-3" data-flow-panel="in">
                    <div className={`${FIGURE} text-app-figure text-app-ink font-medium`}>
                        {fmt.amount(merchant.amount)}
                    </div>
                    <div className="text-muted-foreground text-app-label mt-1">
                        {categoryName} · {spanLabelOf(span, fmt)} · {entriesLabel(merchant.count)}
                    </div>
                    <div className="border-app-rule mt-4 flex min-h-11 items-center justify-between gap-3 border-y">
                        <Button
                            className="text-app-label -ms-2 h-8 gap-1.5 px-2 font-normal"
                            onClick={onBack}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={ArrowLeft02Icon} size={14} />
                            {copy.allMerchants}
                        </Button>
                        <span className="text-muted-foreground text-app-label">
                            {
                                copy.drill.ofCategory({ category: categoryName, percent: fmt.share(merchant.share) })
                                    .value
                            }
                        </span>
                    </div>
                    <section className="mt-4">
                        {entries.length === 0 ? (
                            <p className="text-muted-foreground text-app-label">{entriesLabel(0)}</p>
                        ) : (
                            <EntryList
                                categoryColor={() => color}
                                entries={entries}
                                searchOf={(entry) => ({ ...transactions, entry: entry.id })}
                            />
                        )}
                    </section>
                    <div className="border-app-rule mt-4 border-t pt-4 pb-2">
                        <OpenTransactionsButton search={transactions} />
                    </div>
                </div>
            )}
        </InspectorPane>
    );
}

export interface DrillProps {
    categoryId: string;
    merchant: string | null;
    onBack: () => void;
    onClearMerchant: () => void;
    onSelectMerchant: (name: string) => void;
}

/** One category's merchants, history and selected merchant evidence. */
export function Drill({ categoryId, merchant, onBack, onClearMerchant, onSelectMerchant }: DrillProps) {
    const { filters, ledger } = useDashboard();
    const copy = useIntlayer("dashboard-insights-flow");
    const fmt = useInsightsFormat(ledger);
    const { span } = filters;
    const { color, drill, name } = useDrill(categoryId);
    const selected = merchant === null ? null : (drill.merchants.find((each) => each.name === merchant) ?? null);
    useHotkeys([{ callback: onClearMerchant, hotkey: "Escape", options: { ignoreInputs: true } }], {
        ignoreDefaultPrevented: true,
    });
    return (
        <div className="flex min-w-0 items-start gap-4">
            <div className="@container min-w-0 flex-1">
                <header className="flex min-h-12 min-w-0 items-center py-1">
                    <Button
                        aria-label={copy.back.value}
                        className="text-app-label h-8 gap-1.5 px-2.5 font-medium"
                        onClick={onBack}
                        size="sm"
                        type="button"
                        variant="outline"
                    >
                        <Glyph icon={ArrowLeft02Icon} size={14} />
                        {copy.cashFlow}
                    </Button>
                </header>
                <DrillLead drill={drill} name={name} />
                {drill.spent === 0 ? (
                    <Empty className="py-10">
                        <EmptyHeader>
                            <EmptyTitle className="text-app-body text-app-ink font-medium">
                                {copy.drill.emptyTitle({ category: name }).value}
                            </EmptyTitle>
                            <EmptyDescription className="text-app-label text-app-muted max-w-96">
                                {copy.drill.empty({ category: name, span: fmt.spanName(span) }).value}
                            </EmptyDescription>
                        </EmptyHeader>
                    </Empty>
                ) : (
                    <>
                        <MerchantBars
                            color={color}
                            drill={drill}
                            name={name}
                            onSelectMerchant={onSelectMerchant}
                            selectedName={selected?.name ?? null}
                        />
                        <DrillHistory categoryId={categoryId} color={color} name={name} />
                    </>
                )}
            </div>
            <MerchantInspector
                categoryId={categoryId}
                categoryName={name}
                merchant={selected}
                onBack={onClearMerchant}
                onClose={onClearMerchant}
            />
        </div>
    );
}
