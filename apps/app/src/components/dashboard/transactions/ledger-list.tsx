import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnChange } from "@outlayr/shared/lifecycle";
import { Fragment, useRef } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ChangingAmount } from "@/components/dashboard/changing-money";
import type { EmptyContent } from "@/components/dashboard/home/empty";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { CategoryGlyph } from "@/components/ledger/category-glyph";
import { FeeTile, MerchantTile, TransferTile } from "@/components/ledger/tiles";
import { flowMotion } from "@/components/ui/flow-motion";
import { shownOf, UNCATEGORIZED_ID } from "@/lib/dashboard-series-ledger";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { liftAndClose } from "@/lib/flip";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat, useMetaValue } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import { useDateFormat, timeOfDay } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { BankLogo } from "./email-parts";
import { dayRunsOf, tally } from "./model";
import { TxEmpty } from "./tx-empty";
import type { LedgerList as LedgerListModel } from "./use-ledger-list";

type MoneyOf = ReturnType<typeof useDisplayFormat>["money"];

function primaryOf(row: FoldedRow, { shown }: ReturnType<typeof figureOf>, ledger: Ledger, money: MoneyOf) {
    if ("fromId" in row) {
        const sent = shownOf(ledger, row);
        return money(sent.amount, sent.currency);
    }
    return row.income ? money(shown.amount, shown.currency, "always") : money(-shown.amount, shown.currency);
}

function localOf(
    transfer: boolean,
    row: FoldedRow,
    raw: ReturnType<LedgerListModel["catalog"]["transaction"]>,
    ledger: Ledger,
    money: MoneyOf
) {
    if (transfer) {
        if ("fromId" in row) {
            if (row.sentCurrency === ledger.currency) {
                return row.arrivedCurrency === ledger.currency ? null : money(row.arrived, row.arrivedCurrency);
            }
            return row.unvalued ? null : money(row.sent, row.sentCurrency);
        }
        return null;
    }
    if (raw?.currency && raw.currency !== ledger.currency && !row.unvalued) {
        return money("original" in row ? row.original : 0, raw.currency);
    }
    return null;
}

function markOf(
    transfer: boolean,
    standsAlone: boolean,
    name: string,
    raw: ReturnType<LedgerListModel["catalog"]["transaction"]>,
    list: LedgerListModel,
    row: FoldedRow
): ReactNode {
    if (transfer && "fromId" in row) {
        return <TransferTile from={list.catalog.account(row.fromId)} to={list.catalog.account(row.toId)} />;
    }
    if (standsAlone) {
        return <FeeTile />;
    }
    const held = list.questions.heldBank(row.id);
    if (held !== null) {
        return <BankLogo bank={held} />;
    }
    if ("topId" in row && !raw?.imageKey) {
        const look = list.catalog.category(row.topId);
        if (look.emoji) {
            return <span aria-hidden>{look.emoji}</span>;
        }
        if (look.icon) {
            return <CategoryGlyph aria-hidden name={look.icon} size={18} style={{ color: look.color ?? undefined }} />;
        }
    }
    return <MerchantTile imageUrl={photoSrc(raw?.imageKey)} name={name} size="md" />;
}

function stateOf(picked: boolean, selected: boolean) {
    if (picked) {
        return "picked";
    }
    return selected ? "selected" : "rest";
}

function QuestionMeta({ bank, held }: { bank: string; held: boolean }) {
    const { emails } = useIntlayer("dashboard-transactions");
    return (
        <span className="min-w-0 truncate">
            {bank} · <span className="text-app-warn">{held ? emails.needsDetails : emails.chooseType}</span>
        </span>
    );
}

function CategoryMeta({
    account,
    categoryLabel,
    color,
    missing,
    reviewLabel,
    reviewed,
}: {
    account: string;
    categoryLabel: string;
    color: string | undefined;
    missing: boolean;
    reviewLabel: ReactNode;
    reviewed: boolean;
}) {
    return (
        <>
            {missing ? null : (
                <span
                    aria-hidden
                    className="size-1.5 shrink-0 rounded-full"
                    data-mark
                    style={{ backgroundColor: color }}
                />
            )}
            <span className={cn("min-w-0 truncate", missing ? "text-app-warn" : "text-app-ink")}>{categoryLabel}</span>
            {account === "" ? null : (
                <>
                    <span aria-hidden>·</span>
                    <span className="min-w-0 truncate">{account}</span>
                </>
            )}
            {reviewed ? (
                <>
                    <span aria-hidden>·</span>
                    <span className="text-app-warn shrink-0">{reviewLabel}</span>
                </>
            ) : null}
        </>
    );
}

interface LedgerRowProps {
    hidden: boolean;
    hideReview: boolean;
    list: LedgerListModel;
    onFocus: (id: string) => void;
    onOpen: (row: FoldedRow) => void;
    onPick: (id: string, range: boolean) => void;
    picked: boolean;
    picking: boolean;
    planned: boolean;
    row: FoldedRow;
    selected: boolean;
}

const askedOf = (list: LedgerListModel, id: string, reviewing: boolean) => {
    const question = reviewing ? list.questions.byRow.get(id) : undefined;
    return question ? <QuestionMeta bank={question.bank} held={list.questions.isHeld(id)} /> : null;
};

function LedgerRow({
    hidden,
    hideReview,
    list,
    onFocus,
    onOpen,
    onPick,
    picked,
    picking,
    planned,
    row,
    selected,
}: LedgerRowProps) {
    const { ledger } = useDashboard();
    const { money, clockTime } = useDisplayFormat();
    const { bulk, kind } = useIntlayer("dashboard-transactions");
    const words = useIntlayer("dashboard-ledger");
    const home = useIntlayer("dashboard-home");
    const figure = figureOf(ledger, row);
    const transfer = "fromId" in row;
    const transferNote = transfer ? list.transferNote(row.id).trim() : "";
    const raw = transfer ? undefined : list.catalog.transaction(row.id);
    const name = transfer
        ? `${list.names.account(row.fromId)} → ${list.names.account(row.toId)}`
        : list.names.merchant(row);
    const top = transfer ? undefined : ledger.categories.get(row.topId);
    const category = transfer ? "" : list.names.category(row.topId);
    const missing = !transfer && (row.topId === UNCATEGORIZED_ID || category === "");
    const account = transfer ? "" : list.names.account(row.accountId);
    const reviewed = !hideReview && !transfer && list.review.has(row.id);
    const standsAlone = !transfer && row.feeFor !== null;
    const fee = transfer && row.fees.length > 0 ? tally(ledger, [row]).out : null;
    const tone = !transfer && "income" in row && row.income ? "text-app-income" : "text-app-ink";
    const local = localOf(transfer, row, raw, ledger, money);
    const fixed = planned || list.questions.isHeld(row.id);
    const mark = markOf(transfer, standsAlone, name, raw, list, row);
    const asked = askedOf(list, row.id, hideReview);
    return (
        <div
            className={cn(
                "app-tx-row rounded-app-sm relative -mx-[9px] flex min-h-[71px] min-w-0 items-center gap-2.5 px-[9px] py-1.5 max-xl:min-h-[69px] @4xl:min-h-[54px] @4xl:rounded-none @4xl:border-b",
                picking && "[&,&_button]:scroll-mb-[calc(var(--app-dock-floor)+7.5rem)]"
            )}
            data-entry-row={row.id}
            data-parts
            data-state={stateOf(picked, selected)}
        >
            {fixed ? (
                <span className="relative z-1 flex size-6 shrink-0 items-center justify-center" data-mark>
                    {mark}
                </span>
            ) : (
                <button
                    aria-label={bulk.selectEntry({ name }).value}
                    aria-pressed={picked}
                    className="rounded-app-xs relative z-1 flex size-6 shrink-0 items-center justify-center outline-none"
                    data-mark
                    onClick={(event) => {
                        event.stopPropagation();
                        onPick(row.id, event.shiftKey);
                    }}
                    type="button"
                >
                    {picked ? (
                        <span className="bg-app-tint text-primary-foreground rounded-app-xs grid size-[18px] place-items-center">
                            <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2} />
                        </span>
                    ) : (
                        mark
                    )}
                </button>
            )}
            <button
                aria-current={selected ? "true" : undefined}
                className="flex min-w-0 flex-1 items-center gap-2.5 text-start outline-none"
                data-entry-opener={row.id}
                data-parts
                onClick={(event) => (picking && !fixed ? onPick(row.id, event.shiftKey) : onOpen(row))}
                onFocus={() => onFocus(row.id)}
                onKeyDown={(event) => {
                    if (event.key === " " && !fixed) {
                        event.preventDefault();
                        onPick(row.id, event.shiftKey);
                    }
                }}
                type="button"
            >
                <span
                    className="flex min-w-0 flex-1 flex-col gap-0.5 @4xl:grid @4xl:grid-cols-[1.6fr_1.4fr] @4xl:items-center @4xl:gap-3"
                    data-parts
                >
                    <span
                        className={cn(
                            "text-app-body text-app-ink min-w-0 truncate",
                            selected ? "font-semibold" : "font-medium"
                        )}
                    >
                        {name}
                    </span>
                    <span
                        className="text-app-label text-muted-foreground flex min-w-0 items-center gap-1.5 overflow-hidden whitespace-nowrap @4xl:[&>span:not([aria-hidden])]:flex-1 @4xl:[&>span[aria-hidden]]:hidden"
                        data-parts
                    >
                        {transfer ? (
                            <>
                                <span aria-hidden className="bg-app-income size-1.5 shrink-0 rounded-full" data-mark />
                                <span className="text-app-ink shrink-0">{kind.transfer}</span>
                                {!hidden && fee !== null && fee > 0 ? (
                                    <>
                                        <span aria-hidden>·</span>
                                        <span className="shrink-0 font-mono tabular-nums">
                                            {money(fee, ledger.currency)} {home.transactions.feeWord}
                                        </span>
                                    </>
                                ) : null}
                                {transferNote ? (
                                    <>
                                        <span aria-hidden>·</span>
                                        <span className="min-w-0 truncate">{transferNote}</span>
                                    </>
                                ) : null}
                            </>
                        ) : (
                            (asked ?? (
                                <CategoryMeta
                                    account={account}
                                    categoryLabel={missing ? category || home.uncategorized.value : category}
                                    color={top?.color}
                                    missing={missing}
                                    reviewLabel={words.review.tag}
                                    reviewed={reviewed}
                                />
                            ))
                        )}
                    </span>
                </span>
                <span className="text-muted-foreground text-app-label hidden w-24 text-end font-mono tabular-nums @4xl:block">
                    {clockTime(timeOfDay(row.at, ledger.offsetAt(row.at)))}
                </span>
                <span
                    className="flex shrink-0 flex-col items-end gap-0.5 text-end font-mono tabular-nums @4xl:min-w-24"
                    data-end
                >
                    <span className={cn("text-app-body max-xl:text-app-label font-medium whitespace-nowrap", tone)}>
                        {hidden ? "•••" : primaryOf(row, figure, ledger, money)}
                    </span>
                    {local && !hidden ? (
                        <span className="text-muted-foreground text-app-caption font-normal whitespace-nowrap">
                            {local}
                        </span>
                    ) : null}
                </span>
            </button>
        </div>
    );
}

interface LedgerListProps {
    /** The selected entry's detail sits beside the list, so the other rows recede. */
    besideDetail: boolean;
    empty: EmptyContent;
    grouped: boolean;
    hideReview?: boolean;
    label: string;
    leavingId?: string | null;
    leavingToken?: number | null;
    listed: readonly FoldedRow[];
    list: LedgerListModel;
    onFocusRow: (id: string) => void;
    onLeaveEnd?: (token: number) => void;
    onLeaveStart?: (token: number) => void;
    onOpen: (row: FoldedRow) => void;
    onPick: (id: string, range: boolean) => void;
    onUpcomingChange: (expanded: boolean) => void;
    picked: ReadonlySet<string>;
    queue?: boolean;
    rows: readonly FoldedRow[];
    scopeKey: string;
    selected: string | null;
    selecting?: boolean;
    transfers: boolean;
    upcoming: readonly FoldedRow[];
    upcomingExpanded: boolean;
}

export function LedgerList({
    besideDetail,
    empty,
    grouped,
    hideReview = false,
    label,
    leavingId = null,
    leavingToken = null,
    listed,
    list,
    onFocusRow,
    onLeaveEnd,
    onLeaveStart,
    onOpen,
    onPick,
    onUpcomingChange,
    picked,
    queue = false,
    rows,
    scopeKey,
    selected,
    selecting = false,
    transfers,
    upcoming,
    upcomingExpanded,
}: LedgerListProps) {
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const hidden = useMetaValue("hideAmounts") === "true";
    const { today, yesterday } = useIntlayer("dashboard-transactions");
    const dayName = (day: string) => {
        if (day === ledger.today) {
            return today.value;
        }
        return day === addDays(ledger.today, -1) ? yesterday.value : date.weekdayShort(day);
    };
    const words = useIntlayer("dashboard-ledger");
    const root = useRef<HTMLDivElement>(null);
    const runs = grouped ? dayRunsOf(ledger, rows, listed) : null;
    const picking = selecting || picked.size > 0;
    useOnChange([scopeKey, rows.length, upcoming.length], ([key, count], [priorKey, priorCount]) => {
        if (key === priorKey && priorCount > 0 && count === 0 && upcoming.length === 0) {
            root.current?.querySelector<HTMLElement>("[data-empty-action] button, [data-empty-action] a")?.focus();
        }
        return undefined;
    });
    // Runs inside the flushSync that marks the row, so it measures before the write takes the row out of the ledger.
    useLayoutMirror([leavingId], ([id]) => {
        const host = root.current;
        const leaving = id === null ? null : host?.querySelector<HTMLElement>("[data-leaving]");
        return host && leaving ? liftAndClose(host, leaving) : undefined;
    });
    // The queue closes its own gap above, because the next entry waits for the row to be gone.
    useLayoutMirror([queue], ([queued]) => (queued ? undefined : flowMotion(root.current)));
    const rowNode = (row: FoldedRow, planned: boolean) => {
        const content = (
            <LedgerRow
                hidden={hidden}
                hideReview={hideReview}
                list={list}
                onFocus={onFocusRow}
                onOpen={onOpen}
                onPick={onPick}
                picked={picked.has(row.id)}
                picking={picking}
                planned={planned}
                row={row}
                selected={selected === row.id}
            />
        );
        if (!queue) {
            return <Fragment key={row.id}>{content}</Fragment>;
        }
        return (
            <div
                className="app-queue-row"
                data-flip=""
                data-leaving={leavingId === row.id ? "" : undefined}
                key={row.id}
                onTransitionRun={(event) => {
                    if (
                        leavingId === row.id &&
                        leavingToken !== null &&
                        event.target === event.currentTarget &&
                        event.propertyName === "opacity"
                    ) {
                        onLeaveStart?.(leavingToken);
                    }
                }}
                onTransitionEnd={(event) => {
                    if (
                        leavingId === row.id &&
                        leavingToken !== null &&
                        event.target === event.currentTarget &&
                        event.propertyName === "opacity"
                    ) {
                        onLeaveEnd?.(leavingToken);
                    }
                }}
            >
                {content}
            </div>
        );
    };
    return (
        <div
            aria-label={label}
            className={cn(
                "flex min-w-0 flex-1 flex-col",
                queue && "relative",
                "transition-[padding-bottom] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) motion-reduce:transition-none",
                picking && "select-none xl:pb-24"
            )}
            data-quiet={besideDetail && selected !== null && !picking ? "" : undefined}
            ref={root}
        >
            {rows.length === 0 && upcoming.length === 0 ? <TxEmpty {...empty} /> : null}
            {transfers || upcoming.length === 0 ? null : (
                <button
                    aria-expanded={upcomingExpanded}
                    className="text-app-label flex min-h-9 w-full min-w-0 items-center gap-x-2 border-b py-2 text-start whitespace-normal"
                    onClick={() => onUpcomingChange(!upcomingExpanded)}
                    title={upcomingExpanded ? words.upcoming.hide.value : words.upcoming.show.value}
                    type="button"
                >
                    <HugeiconsIcon
                        aria-hidden
                        className={cn(
                            "text-muted-foreground shrink-0 transition-transform",
                            upcomingExpanded && "rotate-180"
                        )}
                        icon={ArrowDown01Icon}
                        size={14}
                        strokeWidth={2}
                    />
                    <span className="font-semibold">{words.upcoming.title}</span>
                    <span className="text-muted-foreground font-mono tabular-nums">{upcoming.length}</span>
                    <span className="text-muted-foreground text-app-caption">{words.upcoming.notCounted}</span>
                </button>
            )}
            {transfers || !upcomingExpanded ? null : (
                <div className="flex min-w-0 flex-col" data-flow-group>
                    {upcoming.map((row) => rowNode(row, true))}
                </div>
            )}
            {runs === null
                ? rows.map((row) => rowNode(row, false))
                : runs.map((run, index) => (
                      <section
                          className="min-w-0"
                          data-flip=""
                          key={`${run.day}-${runs.slice(0, index).filter(({ day }) => day === run.day).length}`}
                      >
                          <div
                              className={cn(
                                  "app-tx-day text-app-label flex h-10 items-center justify-between gap-3 tabular-nums",
                                  index > 0 && "border-border mt-1.5 box-content border-t pt-1.5 @4xl:border-0"
                              )}
                              data-parts
                          >
                              <span className="text-app-ink @4xl:text-app-body font-semibold">
                                  {dayName(run.day)} · {date.day(run.day)}
                              </span>
                              <span
                                  className={cn("font-mono", run.net > 0 ? "text-app-income" : "text-muted-foreground")}
                              >
                                  <ChangingAmount align="end">
                                      {hidden ? "•••" : money(run.net, ledger.currency, "always")}
                                  </ChangingAmount>
                              </span>
                          </div>
                          <div className="flex min-w-0 flex-col" data-flow-group>
                              {run.rows.map((row) => rowNode(row, false))}
                          </div>
                      </section>
                  ))}
        </div>
    );
}
