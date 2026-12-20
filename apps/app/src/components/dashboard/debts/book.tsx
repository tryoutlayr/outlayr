import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowDownLeft01Icon from "@hugeicons/core-free-icons/ArrowDownLeft01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import Sorting05Icon from "@hugeicons/core-free-icons/Sorting05Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { Fragment, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { RollingMoney } from "@/components/dashboard/transactions/rolling-money";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { addDays } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { ROW_HEAD, ROW_MAIN, ROW_WRAP } from "../recurring/row-style";
import { useDebtFlows } from "./flow-context";
import { askOf, debtSchedule, dueBucket, rowSections } from "./model";
import type { DebtsModel, DebtRow, DueBucket, DueRow } from "./model";
import { DebtMenu, useDebtSide } from "./parts";

export type Tab = "open" | "owesYou" | "youOwe" | "settled";
export type Sort = "due" | "who";

export const TABS: readonly Tab[] = ["open", "owesYou", "youOwe", "settled"];

const GRID = "grid-cols-[15%_minmax(0,1fr)_24%_23%_28px] gap-x-1.5 px-[9px]";
const PHONE_GRID = "grid-cols-[52px_minmax(0,1fr)_auto_28px] gap-x-2 px-1";
const LATE_BG = "bg-[color-mix(in_oklab,var(--color-app-ink)_4%,transparent)]";
const EXIT =
    "data-[leaving=true]:motion-safe:animate-[goal-row-exit_var(--duration-app-dissolve)_var(--ease-app-exit)_both]";

export const settledDue = (rows: readonly DebtRow[]): DueRow[] =>
    rows.map((row) => ({
        account: row,
        behind: 0,
        day: null,
        late: false,
        left: Math.abs(row.amount),
        next: 0,
    }));

function peopleText(
    count: number,
    labels: { nobody: string; people: (count: number) => string; person: string },
    extra?: string
) {
    let base = labels.nobody;
    if (count === 1) {
        base = labels.person;
    } else if (count > 1) {
        base = labels.people(count);
    }
    return extra === undefined ? base : `${base} · ${extra}`;
}

function KpiCell({
    index,
    label,
    note,
    value,
}: {
    index: number;
    label: ReactNode;
    note: ReactNode;
    value: ReactNode;
}) {
    return (
        <div
            className={cn(
                "flex min-w-0 flex-col py-3 @min-[44rem]:py-[19px]",
                index > 0 && "@min-[44rem]:border-app-rule @min-[44rem]:border-s @min-[44rem]:ps-6",
                index < 3 && "@min-[44rem]:pe-6"
            )}
        >
            <dt className="text-app-label text-muted-foreground truncate">{label}</dt>
            <dd className="dash-figure text-app-figure @max-[40rem]:text-app-heading my-0.5 block font-semibold tracking-[-0.04em] whitespace-nowrap tabular-nums">
                {value}
            </dd>
            <dd className="text-muted-foreground text-app-caption hidden @min-[40rem]:block">{note}</dd>
        </div>
    );
}

export function KpiBand({ model }: { model: DebtsModel }) {
    const { book, kpi, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const owesExact = model.owesYou.every((row) => row.account.exact);
    const oweExact = model.youOwe.every((row) => row.account.exact);
    const peopleRows = [...model.owesYou, ...model.youOwe];
    const netExact = peopleRows.every((row) => row.account.exact);
    const cardsExact = model.cards.every((row) => row.account.exact);
    const net = model.totals.owesYou - model.totals.youOwe;
    const creditCard = model.cards.find((card) => card.standing === "owesYou");
    const owesCardCredit = model.owesYou.some((row) => row.card) || creditCard !== undefined;
    const labels = {
        nobody: v2.nobody.value,
        people: (count: number) => kpi.people({ count: String(count) }).value,
        person: kpi.person.value,
    };
    let cardsNote: string = kpi.none.value;
    if (creditCard !== undefined) {
        cardsNote = book.cardCreditNote({
            amount: money(-creditCard.value, ledger.currency),
            name: creditCard.account.name,
        }).value;
    } else if (model.cards.length === 1 && model.cards[0] !== undefined) {
        cardsNote = model.cards[0].account.name;
    } else if (model.cards.length > 1 && model.cards[0] !== undefined) {
        cardsNote = kpi.cardsMore({ name: model.cards[0].account.name, count: String(model.cards.length - 1) }).value;
    }
    const figure = (value: number, exact: boolean) =>
        exact ? (
            <RollingMoney currency={ledger.currency} value={value} />
        ) : (
            <span className="text-muted-foreground">{book.incomplete}</span>
        );
    return (
        <dl className="border-app-rule grid grid-cols-2 border-b @min-[44rem]:grid-cols-4">
            <KpiCell
                index={0}
                label={kpi.owesYou}
                note={peopleText(
                    model.owesYou.length,
                    labels,
                    owesCardCredit ? book.cardCreditSeparate.value : undefined
                )}
                value={figure(model.totals.owesYou, owesExact)}
            />
            <KpiCell
                index={1}
                label={kpi.youOwe}
                note={peopleText(model.youOwe.length, labels)}
                value={figure(model.totals.youOwe, oweExact)}
            />
            <KpiCell
                index={2}
                label={kpi.net}
                note={peopleText(model.owesYou.length + model.youOwe.length, labels)}
                value={figure(net, netExact)}
            />
            <KpiCell index={3} label={kpi.cards} note={cardsNote} value={figure(model.totals.cards, cardsExact)} />
        </dl>
    );
}

export function MissingRateBanner({ model }: { model: DebtsModel }) {
    const { book } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const first = [...model.owesYou, ...model.youOwe, ...model.cards].find((row) => !row.account.exact);
    if (first === undefined) {
        return null;
    }
    return (
        <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2">
            <p className="text-app-danger-text text-app-label min-w-0 wrap-anywhere">
                {
                    book.missingRate({
                        name: first.account.name,
                        amount: money(first.account.balance, first.account.currency),
                    }).value
                }
            </p>
            <Button
                className="shrink-0"
                nativeButton={false}
                render={<Link to="/settings/currency" />}
                size="sm"
                variant="outline"
            >
                {book.viewRates}
            </Button>
        </div>
    );
}

export function NewDebtButton() {
    const { newDebt } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <Button
            className="max-sm:min-h-10"
            onClick={() => open({ kind: "new", personId: null, verb: "lent" })}
            type="button"
            variant="default"
        >
            <Glyph icon={Add01Icon} size={15} />
            {newDebt}
        </Button>
    );
}

const TAB_TRIGGER =
    "text-muted-foreground data-active:text-app-ink hover:text-app-ink text-app-label h-full flex-1 gap-1.5 rounded-none px-0 font-medium";
const TAB_COUNT = "dash-figure text-muted-foreground text-app-caption font-normal tabular-nums";

export function BookControls({
    counts,
    onSort,
    onTab,
    sort,
    tab,
}: {
    counts: Record<Tab, number>;
    onSort: (sort: Sort) => void;
    onTab: (tab: Tab) => void;
    sort: Sort;
    tab: Tab;
}) {
    const { tabs, v2 } = useIntlayer("dashboard-debts");
    const empty = TABS.every((each) => counts[each] === 0);
    const labels: Record<Tab, ReactNode> = {
        open: v2.open,
        owesYou: tabs.owesYou,
        settled: tabs.settled,
        youOwe: tabs.youOwe,
    };
    const ariaLabels: Record<Tab, string> = {
        open: v2.open.value,
        owesYou: tabs.owesYou.value,
        settled: tabs.settled.value,
        youOwe: tabs.youOwe.value,
    };
    return (
        <div className="flex min-h-11 items-center justify-between gap-2 @min-[40rem]:min-h-[62px]">
            <Tabs
                className="min-w-0 flex-1 gap-0"
                onValueChange={(value) => {
                    if (value === "open" || value === "owesYou" || value === "youOwe" || value === "settled") {
                        onTab(value);
                    }
                }}
                value={tab}
            >
                <TabsList
                    aria-label={ariaLabels[tab]}
                    className="w-full gap-0 bg-transparent p-0 group-data-horizontal/tabs:h-full"
                    indicatorClassName="bg-app-ink"
                    underline="flush"
                    variant="line"
                >
                    {TABS.map((each) => (
                        <TabsTrigger className={TAB_TRIGGER} key={each} value={each}>
                            {labels[each]}
                            <span className={TAB_COUNT}>{counts[each]}</span>
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            {tab === "settled" || empty ? null : <SortButton onSort={onSort} sort={sort} />}
        </div>
    );
}

function SortButton({ onSort, sort }: { onSort: (sort: Sort) => void; sort: Sort }) {
    const { v2 } = useIntlayer("dashboard-debts");
    const current = sort === "due" ? v2.byDueDate : v2.byWhoOwes;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={current.value}
                        className="h-8 shrink-0 px-3 max-[40rem]:w-8 max-[40rem]:px-0"
                        size="sm"
                        type="button"
                        variant="outline"
                    />
                }
            >
                <span className="hidden @min-[40rem]:inline">{current}</span>
                <Glyph className="hidden @min-[40rem]:inline" icon={ArrowDown01Icon} size={14} />
                <Glyph className="@min-[40rem]:hidden" icon={Sorting05Icon} size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-44" sideOffset={4}>
                <DropdownMenuItem className="justify-between" onClick={() => onSort("due")}>
                    {v2.byDueDate}
                    {sort === "due" ? <Glyph icon={Tick02Icon} size={15} /> : null}
                </DropdownMenuItem>
                <DropdownMenuItem className="justify-between" onClick={() => onSort("who")}>
                    {v2.byWhoOwes}
                    {sort === "who" ? <Glyph icon={Tick02Icon} size={15} /> : null}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

interface DisplayRow {
    item: DueRow;
    key: string;
    leaving: boolean;
    settled: boolean;
}

interface DisplaySection {
    bucket: DueBucket | null;
    key: string;
    label: ReactNode;
    range: string | null;
    red: boolean;
    rows: DisplayRow[];
}

function useLabeledSections(rows: readonly DueRow[], sort: Sort, tab: Tab, today: string): DisplaySection[] {
    const { kpi, v2 } = useIntlayer("dashboard-debts");
    const date = useDateFormat();
    const settled = tab === "settled";
    return rowSections(rows, sort, settled, today).map((section) => {
        let label: ReactNode = v2.noDate;
        let red = false;
        let range: string | null = null;
        if (section.key === "owesYou") {
            label = kpi.owesYou;
        } else if (section.key === "youOwe") {
            label = kpi.youOwe;
        } else if (section.key === "cards") {
            label = kpi.cards;
        } else if (section.bucket === "late") {
            label = v2.late;
            red = true;
        } else if (section.bucket === "thisWeek") {
            label = v2.thisWeek;
            range = `${date.day(today)} - ${date.day(addDays(today, 7))}`;
        } else if (section.bucket === "laterThisMonth") {
            label = v2.laterIn({ month: date.month(today.slice(0, 7)) });
        } else if (section.bucket === "later") {
            label =
                section.key.slice(0, 4) === today.slice(0, 4) ? date.month(section.key) : date.monthYear(section.key);
        }
        return {
            bucket: section.bucket,
            key: section.key,
            label,
            range,
            red,
            rows: section.rows.map((item) => ({
                item,
                key: item.account.account.id,
                leaving: false,
                settled,
            })),
        };
    });
}

function useEnteringIds(ids: readonly string[], resetKey: string) {
    const [entering, setEntering] = useState<ReadonlySet<string>>(() => new Set());
    const seen = useRef({ key: resetKey, ids: new Set(ids) });
    const timers = useTimers();
    useOnChange([resetKey, ids.join("|")], () => {
        if (seen.current.key !== resetKey) {
            seen.current = { key: resetKey, ids: new Set(ids) };
            setEntering(new Set());
            return;
        }
        const fresh = ids.filter((id) => !seen.current.ids.has(id));
        seen.current = { key: resetKey, ids: new Set(ids) };
        if (fresh.length === 0) {
            return;
        }
        setEntering(new Set(fresh));
        return timers.after(260, () => setEntering(new Set()));
    });
    return entering;
}

const idsOf = (sections: readonly DisplaySection[]) =>
    sections.flatMap((section) => section.rows.map((row) => row.key)).join("|");

function useLeavingSections(current: DisplaySection[], resetKey: string) {
    const [previous, setPrevious] = useState<{ key: string; sections: DisplaySection[] }>({
        key: resetKey,
        sections: current,
    });
    const timers = useTimers();
    let base = previous.sections;
    if (previous.key !== resetKey) {
        base = current;
        setPrevious({ key: resetKey, sections: current });
    }
    const currentIds = idsOf(current);
    const live = new Set(current.flatMap((section) => section.rows.map((row) => row.key)));
    const leaving = base.flatMap((section) =>
        section.rows.flatMap((row, index) =>
            live.has(row.key) ? [] : [{ item: row.item, index, key: row.key, section, settled: row.settled }]
        )
    );
    useOnChange([currentIds, resetKey], () => {
        if (leaving.length === 0) {
            setPrevious({ key: resetKey, sections: current });
            return;
        }
        if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
            setPrevious({ key: resetKey, sections: current });
            return;
        }
        return timers.after(220, () => setPrevious({ key: resetKey, sections: current }));
    });
    const currentByKey = new Map(current.map((section) => [section.key, section]));
    const shown: DisplaySection[] = [];
    for (const section of base) {
        const liveSection = currentByKey.get(section.key);
        const mine = leaving.filter((entry) => entry.section.key === section.key);
        if (liveSection === undefined) {
            if (mine.length > 0) {
                shown.push({
                    ...section,
                    rows: mine.map((entry) => ({
                        item: entry.item,
                        key: entry.key,
                        leaving: true,
                        settled: entry.settled,
                    })),
                });
            }
            continue;
        }
        if (shown.some((each) => each.key === liveSection.key)) {
            continue;
        }
        const rows = liveSection.rows.map((row) => ({ ...row }));
        for (const entry of mine) {
            rows.splice(Math.min(entry.index, rows.length), 0, {
                item: entry.item,
                key: entry.key,
                leaving: true,
                settled: entry.settled,
            });
        }
        shown.push({ ...liveSection, rows });
    }
    for (const section of current) {
        if (!shown.some((each) => each.key === section.key)) {
            shown.push(section);
        }
    }
    return shown;
}

function GroupHead({ label, range, red }: { label: ReactNode; range: string | null; red: boolean }) {
    return (
        <div className="border-app-rule text-app-label @max-[39rem]:text-app-caption flex min-h-[35px] items-center gap-2.5 border-y px-[9px] font-semibold @max-[39rem]:min-h-[32px] @max-[39rem]:px-1">
            <span className={red ? "text-app-danger-text" : undefined}>{label}</span>
            {range === null ? null : (
                <span className="text-muted-foreground text-app-caption font-normal">{range}</span>
            )}
        </div>
    );
}

function DirectionArrow({ inFlow }: { inFlow: boolean }) {
    return (
        <Glyph
            aria-hidden
            className="me-1 inline-block align-[-1px]"
            icon={inFlow ? ArrowDownLeft01Icon : ArrowUpRight01Icon}
            size={14}
        />
    );
}

function RowBalance({ amount, inFlow, settled }: { amount: ReactNode; inFlow: boolean; settled: boolean }) {
    return (
        <span className="dash-figure text-app-label font-semibold whitespace-nowrap tabular-nums">
            {settled ? null : <DirectionArrow inFlow={inFlow} />}
            {amount}
        </span>
    );
}

function RowDetailCell({
    dateText,
    movementLabel,
    nextAmount,
    noPlan,
    schedule,
    settled,
}: {
    dateText: string;
    movementLabel: ReactNode;
    nextAmount: ReactNode;
    noPlan: ReactNode;
    schedule: boolean;
    settled: boolean;
}) {
    if (settled) {
        return <span className="text-app-label truncate">{movementLabel}</span>;
    }
    if (!schedule) {
        return <span className="text-muted-foreground text-app-label whitespace-nowrap">{noPlan}</span>;
    }
    return (
        <span className="flex min-w-0 flex-col leading-5">
            <span className="dash-figure text-app-label font-medium whitespace-nowrap tabular-nums">{nextAmount}</span>
            <span className="text-muted-foreground text-app-caption whitespace-nowrap">{dateText}</span>
        </span>
    );
}

function rowSubtitle(
    side: ReactNode,
    sideText: string,
    late: boolean,
    sortedByWho: boolean,
    lateLabel: ReactNode
): ReactNode {
    if (!sortedByWho || !late) {
        return side;
    }
    return (
        <>
            <span className="text-app-danger-text">{lateLabel}</span>
            <span> · </span>
            <span>{sideText}</span>
        </>
    );
}

function RowHead({
    accountName,
    ariaLabel,
    balance,
    dateText,
    highlight,
    lateRing,
    lastInGroup,
    menu,
    movementLabel,
    nextAmountText,
    nextSub,
    noPlan,
    onOpen,
    openerId,
    phone,
    selected,
    settled,
    scheduleExists,
    subtitle,
    payBy,
}: {
    openerId: string;
    accountName: string;
    ariaLabel: string;
    balance: ReactNode;
    dateText: string;
    highlight: boolean;
    lateRing: boolean;
    lastInGroup: boolean;
    menu: ReactNode;
    movementLabel: ReactNode;
    nextAmountText: ReactNode;
    nextSub: string | null;
    noPlan: ReactNode;
    onOpen: () => void;
    phone: boolean;
    selected: boolean;
    settled: boolean;
    scheduleExists: boolean;
    subtitle: ReactNode;
    payBy: string;
}) {
    const rowHead = cn(
        ROW_HEAD,
        "grid items-center",
        phone ? PHONE_GRID : GRID,
        phone ? "min-h-[54px]" : "min-h-[60px]",
        lastInGroup && "border-b-0",
        lateRing &&
            `${LATE_BG} rounded-app-sm after:rounded-app-sm z-10 border-b-transparent after:pointer-events-none after:absolute after:inset-0 after:z-20 after:shadow-[inset_0_0_0_1px_var(--color-app-danger-text)]`
    );
    let payByTone = "dash-figure text-app-label";
    if (lateRing) {
        payByTone = cn(payByTone, "text-app-danger-text");
    }
    return (
        <div className={rowHead} data-late={lateRing || undefined} data-lit={highlight || undefined} data-row-head>
            <button
                aria-current={selected ? "true" : undefined}
                aria-label={ariaLabel}
                className={ROW_MAIN}
                data-recurring-opener={openerId}
                data-row-main
                onClick={onOpen}
                type="button"
            />
            <span className={payByTone}>{payBy}</span>
            <span className="flex min-w-0 flex-col">
                <span className="text-app-body truncate font-medium">{accountName}</span>
                <span className="text-muted-foreground text-app-caption truncate">{subtitle}</span>
            </span>
            {phone ? (
                <span className="flex min-w-0 flex-col items-end">
                    {balance}
                    {nextSub === null ? null : (
                        <span className="text-muted-foreground text-app-caption whitespace-nowrap">{nextSub}</span>
                    )}
                </span>
            ) : (
                <>
                    <RowDetailCell
                        dateText={dateText}
                        movementLabel={movementLabel}
                        nextAmount={nextAmountText}
                        noPlan={noPlan}
                        schedule={scheduleExists}
                        settled={settled}
                    />
                    <span className="flex justify-end">{balance}</span>
                </>
            )}
            <span className="relative z-10 flex justify-end">{menu}</span>
        </div>
    );
}

function rowView({
    date,
    item,
    kinds,
    lateLabel,
    money,
    noPlan,
    settled,
    side,
    sideText,
    sort,
    today,
}: {
    date: ReturnType<typeof useDateFormat>;
    item: DueRow;
    kinds: ReturnType<typeof useIntlayer<"dashboard-debts">>["kinds"];
    lateLabel: ReactNode;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    noPlan: ReactNode;
    settled: boolean;
    side: ReactNode;
    sideText: string;
    sort: Sort;
    today: string;
}) {
    const debt = item.account;
    const { account } = debt;
    const { currency } = account;
    const inFlow = debt.standing === "owesYou";
    const late = !settled && (item.late || dueBucket(item.day, today) === "late");
    const isToday = !settled && !late && item.day === today;
    const [movement] = debt.facts.movements;
    let movementLabel: ReactNode = "–";
    if (movement !== undefined) {
        movementLabel = kinds[movement.kind];
    }
    const liveLine = debt.line?.endedOn === null ? debt.line : null;
    const schedule = liveLine === null ? null : debtSchedule(item, today);
    let nextDay: string | null = null;
    if (schedule !== null) {
        nextDay = schedule.rows[0]?.day ?? liveLine?.targetDay ?? null;
    }
    const nextAmount = item.next > 0 ? item.next : item.left;
    const lastDay = movement?.day ?? debt.lastDay;
    let payBy = "";
    if (settled && lastDay) {
        payBy = date.day(lastDay);
    } else if (!settled && item.day) {
        payBy = date.day(item.day);
    }
    const showNextSub =
        !settled && schedule !== null && nextDay !== null && (item.next !== item.left || nextDay !== item.day);
    let nextSub: string | null = null;
    if (showNextSub && nextDay !== null) {
        nextSub = `${money(nextAmount, currency)} · ${date.day(nextDay)}`;
    }
    let dateText = "";
    if (nextDay !== null) {
        dateText = date.day(nextDay);
    }
    return {
        accountName: account.name,
        ariaLabel: `${account.name}, ${sideText}, ${money(item.left, currency)}`,
        balance: money(item.left, currency),
        dateText,
        inFlow,
        isToday,
        late,
        movementLabel,
        nextAmountText: money(nextAmount, currency),
        nextSub,
        noPlan,
        payBy,
        scheduleExists: schedule !== null,
        subtitle: rowSubtitle(side, sideText, late && !debt.card, sort === "who", lateLabel),
    };
}

function BookRow({
    entering,
    item,
    lastInGroup,
    leaving,
    onOpen,
    phone,
    selected,
    settled,
    sort,
    today,
}: {
    entering: boolean;
    item: DueRow;
    lastInGroup: boolean;
    leaving: boolean;
    onOpen: (row: DebtRow) => void;
    phone: boolean;
    selected: boolean;
    settled: boolean;
    sort: Sort;
    today: string;
}) {
    const { kinds, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const [menuOpen, setMenuOpen] = useState(false);
    const debt = item.account;
    const side = useDebtSide(debt);
    const view = rowView({
        date,
        item,
        kinds,
        lateLabel: v2.late,
        money,
        noPlan: v2.noPlan,
        settled,
        side,
        sideText: side.value,
        sort,
        today,
    });
    const highlight = menuOpen || view.isToday || selected;
    const lateRing = view.late && !highlight;
    const wrapper = cn(
        ROW_WRAP,
        "grid grid-rows-[1fr]",
        entering && !leaving && "app-row-in",
        lateRing && "has-[+[data-late=true]]:[&_[data-row-head]]:border-b-transparent",
        EXIT
    );
    return (
        <div
            className={wrapper}
            data-key={item.account.account.id}
            data-late={lateRing || undefined}
            data-leaving={leaving ? "true" : undefined}
            data-lit={highlight || undefined}
            inert={leaving || undefined}
        >
            <div className="min-h-0 overflow-hidden">
                <RowHead
                    accountName={view.accountName}
                    ariaLabel={view.ariaLabel}
                    balance={<RowBalance amount={view.balance} inFlow={view.inFlow} settled={settled} />}
                    dateText={view.dateText}
                    highlight={highlight}
                    lateRing={lateRing}
                    lastInGroup={lastInGroup}
                    menu={<DebtMenu next={askOf(item)} onOpenChange={setMenuOpen} row={debt} />}
                    movementLabel={view.movementLabel}
                    nextAmountText={view.nextAmountText}
                    nextSub={view.nextSub}
                    noPlan={view.noPlan}
                    onOpen={() => onOpen(debt)}
                    openerId={item.account.account.id}
                    phone={phone}
                    selected={selected}
                    settled={settled}
                    scheduleExists={view.scheduleExists}
                    subtitle={view.subtitle}
                    payBy={view.payBy}
                />
            </div>
        </div>
    );
}

function HeadRow({ phone, settled }: { phone: boolean; settled: boolean }) {
    const { book, columns, v2 } = useIntlayer("dashboard-debts");
    const labels = settled ? [book.last, columns.name, columns.movement] : [book.payBy, columns.name, book.nextPayment];
    return (
        <div
            className={cn(
                "text-muted-foreground text-app-caption grid items-center",
                phone ? cn(PHONE_GRID, "min-h-[30px]") : cn(GRID, "min-h-[38px]")
            )}
        >
            <span>{labels[0]}</span>
            <span>{labels[1]}</span>
            {phone ? (
                <>
                    <span className="text-end">{v2.columns.left}</span>
                    <span />
                </>
            ) : (
                <>
                    <span>{labels[2]}</span>
                    <span className="text-end">{v2.columns.left}</span>
                    <span />
                </>
            )}
        </div>
    );
}

function ListBlock({
    entering,
    onOpen,
    phone,
    selected,
    settledList,
    shown,
    sort,
    today,
}: {
    entering: ReadonlySet<string>;
    onOpen: (row: DebtRow) => void;
    phone: boolean;
    selected: string | null;
    settledList: boolean;
    shown: readonly DisplaySection[];
    sort: Sort;
    today: string;
}) {
    return (
        <div className={phone ? "@min-[40rem]:hidden" : "hidden @min-[40rem]:block"} data-recurring-list tabIndex={-1}>
            <HeadRow phone={phone} settled={settledList} />
            {shown.map((section) => (
                <Fragment key={section.key}>
                    {settledList ? null : <GroupHead label={section.label} range={section.range} red={section.red} />}
                    {section.rows.map((display, index) => (
                        <BookRow
                            entering={entering.has(display.key)}
                            item={display.item}
                            key={display.key}
                            lastInGroup={index === section.rows.length - 1}
                            leaving={display.leaving}
                            onOpen={onOpen}
                            phone={phone}
                            selected={selected === display.key}
                            settled={settledList}
                            sort={sort}
                            today={today}
                        />
                    ))}
                </Fragment>
            ))}
        </div>
    );
}

export function BookList({
    onOpen,
    rows,
    selected,
    sort,
    tab,
    today,
}: {
    onOpen: (row: DebtRow) => void;
    rows: readonly DueRow[];
    selected: string | null;
    sort: Sort;
    tab: Tab;
    today: string;
}) {
    const sections = useLabeledSections(rows, sort, tab, today);
    const resetKey = `${tab}-${sort}`;
    const entering = useEnteringIds(
        rows.map((item) => item.account.account.id),
        resetKey
    );
    const shown = useLeavingSections(sections, resetKey);
    const settledList = tab === "settled";
    const shared = {
        entering,
        onOpen,
        selected,
        settledList,
        shown,
        sort,
        today,
    };
    return (
        <>
            <ListBlock {...shared} phone={false} />
            <ListBlock {...shared} phone />
        </>
    );
}

export function EmptyDebts() {
    const { empty } = useIntlayer("dashboard-debts");
    return (
        <Empty className="gap-3 border-0 p-0 py-16">
            <EmptyHeader className="max-w-[420px] gap-2">
                <EmptyTitle className="text-app-title font-semibold tracking-tight">{empty.title}</EmptyTitle>
                <EmptyDescription className="text-muted-foreground text-app-label">{empty.line}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="w-auto max-w-none">
                <NewDebtButton />
            </EmptyContent>
        </Empty>
    );
}

export function EmptyTab({ counts, onTab, tab }: { counts: Record<Tab, number>; onTab: (tab: Tab) => void; tab: Tab }) {
    const { empty, tabs, v2 } = useIntlayer("dashboard-debts");
    const fallback: Tab = TABS.find((each) => each !== tab && (counts[each] ?? 0) > 0) ?? "open";
    const labels: Record<Tab, ReactNode> = {
        open: v2.open,
        owesYou: tabs.owesYou,
        settled: tabs.settled,
        youOwe: tabs.youOwe,
    };
    return (
        <Empty className="gap-3 border-0 p-0 py-16">
            <EmptyHeader className="max-w-[420px] gap-2">
                <EmptyTitle className="text-app-title font-semibold tracking-tight">{empty.tabTitle}</EmptyTitle>
                <EmptyDescription className="text-muted-foreground text-app-label">{empty.tabLine}</EmptyDescription>
            </EmptyHeader>
            <EmptyContent className="w-auto max-w-none">
                <Button onClick={() => onTab(fallback)} type="button" variant="outline">
                    {labels[fallback]}
                </Button>
            </EmptyContent>
        </Empty>
    );
}
