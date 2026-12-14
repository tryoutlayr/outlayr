import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Sorting05Icon from "@hugeicons/core-free-icons/Sorting05Icon";
import { useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { useNavigate } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Frame } from "panelui-web/frame";
import { Menu } from "panelui-web/menu";
import { Table } from "panelui-web/table";
import { Tabs } from "panelui-web/tabs";
import { Fragment, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Cell, DataTable } from "@/components/dashboard/accounts/accounts-ui";
import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDocked } from "@/components/dashboard/insights/use-wide";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { MenuContent } from "@/components/ui/menu-content";
import { useTabReveal } from "@/components/ui/tab-reveal";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { PanelBar, useDockedKeys } from "../recurring/dock";
import { DebtDock } from "./debt-detail";
import { DebtFlowsProvider } from "./debt-flows";
import { EmptyList, Progress, Stat, Stats } from "./figures";
import { useDebtFlows } from "./flow-context";
import { askOf, dueRows, nextPayment, rowSections } from "./model";
import type { DebtRow, DebtsModel, DueRow } from "./model";
import { useDebtSide, DebtMenu, DetailMenu, MonthFlows, PersonSummary, useDebts } from "./parts";
import type { DebtsSearch, SetDebtsSearch } from "./search";

type Tab = "open" | "owesYou" | "youOwe" | "settled";
type Sort = "due" | "who";

const TABS: readonly Tab[] = ["open", "owesYou", "youOwe", "settled"];
const NOOP: SetDebtsSearch = () => undefined;
const EMPTY_SEARCH: DebtsSearch = {};
const EMPTY_COUNTS: Record<Tab, number | null> = { open: null, owesYou: null, settled: null, youOwe: null };
const EMPTY_IDS: ReadonlySet<string> = new Set();
const TABLE =
    "[&_thead_th]:h-9.25 [&_thead_th]:px-4 [&_tbody_td]:px-4 @max-[48rem]:[&_tr>*]:px-2! @max-[48rem]:[&_th]:whitespace-normal!";
const GROUP = "bg-app-fill/50 text-muted-foreground text-app-caption px-4 py-2 font-medium";

// SAFETY: `--i` is a custom property the stagger keyframes read, which CSSProperties does not list.
const rowStyle = (index: number): CSSProperties => ({ "--i": Math.min(index, 12) }) as CSSProperties;

const openRowsOf = (model: DebtsModel) => [...model.owesYou, ...model.youOwe, ...model.cards];

const netOf = (model: DebtsModel) => model.totals.owesYou - model.totals.youOwe;

const toneOf = (value: number) => {
    if (value > 0) {
        return "text-app-income";
    }
    return value < 0 ? "text-app-spend" : "text-muted-foreground";
};

function Kpis({ model }: { model: DebtsModel }) {
    const { ledger } = useDashboard();
    const { kpi, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const count = model.youOwe.length + model.owesYou.length;
    const people = (total: number) => {
        if (total === 0) {
            return v2.nobody;
        }
        return total === 1 ? kpi.person : kpi.people({ count: total });
    };
    const net = netOf(model);
    return (
        <Stats>
            <Stat
                label={kpi.youOwe}
                note={people(model.youOwe.length)}
                value={<span className="app-rise-in">{money(model.totals.youOwe, ledger.currency)}</span>}
            />
            <Stat
                label={kpi.owesYou}
                note={people(model.owesYou.length)}
                value={<span className="app-rise-in">{money(model.totals.owesYou, ledger.currency)}</span>}
            />
            <Stat
                compactHidden
                label={kpi.net}
                note={people(count)}
                tone={toneOf(net)}
                value={<span className="app-rise-in">{money(net, ledger.currency, "always")}</span>}
            />
        </Stats>
    );
}

function PersonAvatar({ row }: { row: DebtRow }) {
    if (row.card) {
        return (
            <span className="bg-app-fill text-muted-foreground rounded-app-md flex size-8 shrink-0 items-center justify-center">
                <Glyph icon={CreditCardIcon} size={15} />
            </span>
        );
    }
    return (
        <span className="bg-app-fill text-muted-foreground text-app-caption flex size-8 shrink-0 items-center justify-center rounded-full font-medium">
            {row.account.name.trim().charAt(0).toLocaleUpperCase()}
        </span>
    );
}

function RepaidCell({ row }: { row: DebtRow }) {
    const { detail } = useIntlayer("dashboard-debts");
    const { added, repaid } = row.facts;
    if (added.total <= 0) {
        return <span className="text-muted-foreground text-app-caption">–</span>;
    }
    return (
        <Progress
            className="w-24 @[48rem]:w-28"
            label={detail.paidBack.value}
            share={repaid.total / added.total}
            tone={row.standing === "owesYou" ? "bg-app-income" : "bg-app-tint"}
        />
    );
}

function DueCell({ item }: { item: DueRow }) {
    const { detail, kpi, plan, v2 } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const settled = item.account.standing === "settled";
    const showAmount = !settled && !item.late && item.behind <= 0 && item.next > 0;
    let label: ReactNode = item.day ? date.day(item.day) : "–";
    let note: ReactNode = v2.noPlan;
    if (settled) {
        label = detail.settled;
        note = plan.paidBack({ date: date.day(item.account.facts.since ?? item.account.lastDay) });
    } else if (item.late) {
        note = v2.overdue;
    } else if (item.behind > 0) {
        note = kpi.behind({ amount: money(item.behind, item.account.account.currency) });
    } else if (showAmount) {
        note = money(item.next, item.account.account.currency);
    }
    return (
        <span className="flex min-w-0 flex-col leading-5">
            <span
                className={`text-app-label ${item.late || item.behind > 0 ? "text-app-warn font-medium" : ""} ${settled ? "" : "dash-figure"}`}
            >
                {label}
            </span>
            <span
                className={`text-app-caption ${item.late || item.behind > 0 ? "text-app-warn" : "text-muted-foreground"} ${showAmount ? "dash-figure" : "whitespace-nowrap @max-[42rem]:max-w-28 @max-[42rem]:whitespace-normal"}`}
            >
                {note}
            </span>
        </span>
    );
}

function BalanceCell({ item }: { item: DueRow }) {
    const { money } = useDisplayFormat();
    return (
        <span className="dash-figure text-app-label font-medium tabular-nums">
            {money(item.left, item.account.account.currency)}
        </span>
    );
}

function DebtRowView({
    enter,
    index,
    item,
    onOpen,
    selected,
}: {
    enter: boolean;
    index: number;
    item: DueRow;
    onOpen: (row: DebtRow) => void;
    selected: boolean;
}) {
    const row = item.account;
    return (
        <Table.Row
            aria-selected={selected}
            className={`group hover:bg-app-hover relative h-18 ${enter ? "app-row-in" : ""} ${selected ? "app-tint-flash bg-app-tint/10" : ""}`}
            style={rowStyle(index)}
        >
            <Cell className="w-full max-w-0 min-w-28">
                <button
                    aria-current={selected ? "true" : undefined}
                    className="flex w-full min-w-0 items-center gap-2.5 text-start outline-none after:absolute after:inset-0 focus-visible:underline"
                    data-recurring-opener={row.account.id}
                    onClick={() => onOpen(row)}
                    type="button"
                >
                    <PersonAvatar row={row} />
                    <span className="text-app-label block min-w-0 truncate font-medium">{row.account.name}</span>
                </button>
            </Cell>
            <Cell>
                <TypeCell row={row} />
            </Cell>
            <Cell>
                <RepaidCell row={row} />
            </Cell>
            <Cell>
                <DueCell item={item} />
            </Cell>
            <Cell figure>
                <BalanceCell item={item} />
            </Cell>
            <Cell>
                <span
                    className={`relative z-10 flex justify-end group-focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100 ${selected ? "opacity-100" : "opacity-0"}`}
                >
                    <DebtMenu next={askOf(item)} row={row} />
                </span>
            </Cell>
        </Table.Row>
    );
}

function TypeCell({ row }: { row: DebtRow }) {
    const side = useDebtSide(row);
    return <span className="text-muted-foreground text-app-label min-w-0 truncate">{side}</span>;
}

function GroupRow({ count, label }: { count?: number; label: ReactNode }) {
    return (
        <Table.Row className="bg-app-fill/50 hover:bg-app-fill/50">
            <Table.Cell className="text-muted-foreground text-app-caption h-8.5 py-0 font-semibold" colSpan={6}>
                {label}
                {count === undefined ? null : ` · ${count}`}
            </Table.Cell>
        </Table.Row>
    );
}

function settledRows(rows: readonly DebtRow[]): DueRow[] {
    return rows.map((row) => ({
        account: row,
        behind: 0,
        day: null,
        late: false,
        left: row.amount,
        next: 0,
    }));
}

const rowsIn = (which: Tab, due: readonly DueRow[], settled: readonly DueRow[]): DueRow[] => {
    if (which === "settled") {
        return [...settled];
    }
    if (which === "owesYou") {
        return due.filter((item) => item.account.standing === "owesYou");
    }
    if (which === "youOwe") {
        return due.filter((item) => item.account.standing === "youOwe");
    }
    // An overpaid card is money coming back, so it belongs under Owes you, never under Open.
    return due.filter((item) => !(item.account.card && item.account.standing === "owesYou"));
};

function useSections(rows: readonly DueRow[], sort: Sort, tab: Tab, today: string) {
    const { groups, kpi, v2 } = useIntlayer("dashboard-debts");
    const date = useDateFormat();
    const settled = tab === "settled";
    return rowSections(rows, sort, settled, today).map((section) => {
        let label: ReactNode = v2.noDate;
        if (section.key === "settled") {
            label = groups.settled;
        } else if (section.key === "owesYou") {
            label = kpi.owesYou;
        } else if (section.key === "youOwe") {
            label = kpi.youOwe;
        } else if (section.key === "cards") {
            label = kpi.cards;
        } else if (section.bucket === "late") {
            label = v2.late;
        } else if (section.bucket === "thisWeek") {
            label = v2.thisWeek;
        } else if (section.bucket === "laterThisMonth") {
            label = v2.laterIn({ month: date.month(today.slice(0, 7)) });
        } else if (section.bucket === "later") {
            const sameYear = section.key.slice(0, 4) === today.slice(0, 4);
            label = v2.laterIn({ month: sameYear ? date.month(section.key) : date.monthYear(section.key) });
        }
        return { ...section, label };
    });
}

function TableBody({
    enter,
    enterIds,
    onOpen,
    rows,
    selected,
    sort,
    tab,
    today,
}: {
    enter: boolean;
    enterIds: ReadonlySet<string>;
    onOpen: (row: DebtRow) => void;
    rows: readonly DueRow[];
    selected: string | null;
    sort: Sort;
    tab: Tab;
    today: string;
}) {
    const shown = useSections(rows, sort, tab, today).filter((section) => section.rows.length > 0);
    const offsets = shown.map((_, group) =>
        shown.slice(0, group).reduce((total, section) => total + section.rows.length, 0)
    );
    return (
        <>
            {shown.map((section, group) => (
                <Fragment key={section.key}>
                    <GroupRow count={section.rows.length} label={section.label} />
                    {section.rows.map((item, index) => (
                        <DebtRowView
                            enter={enter && enterIds.has(item.account.account.id)}
                            index={(offsets[group] ?? 0) + index}
                            item={item}
                            key={item.account.account.id}
                            onOpen={onOpen}
                            selected={selected === item.account.account.id}
                        />
                    ))}
                </Fragment>
            ))}
        </>
    );
}

function CompactRow({ item, onOpen }: { item: DueRow; onOpen: (row: DebtRow) => void }) {
    const { v2, kpi, plan } = useIntlayer("dashboard-debts");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const row = item.account;
    const side = useDebtSide(row);
    const { added, repaid } = row.facts;
    const share = added.total > 0 ? repaid.total / added.total : 0;
    const percent = Math.round(Math.max(0, Math.min(1, share)) * 100);
    let due: ReactNode = v2.noPlan;
    if (row.standing === "settled") {
        due = plan.paidBack({ date: date.day(row.facts.since ?? row.lastDay) });
    } else if (item.late) {
        due = (
            <>
                {v2.overdue} {item.day ? <span className="dash-figure">{date.day(item.day)}</span> : null}
            </>
        );
    } else if (item.behind > 0) {
        due = kpi.behind({ amount: money(item.behind, row.account.currency) });
    } else if (item.day) {
        due = <span className="dash-figure">{date.day(item.day)}</span>;
    }
    return (
        <div className="relative flex min-h-14 items-center gap-3 border-b px-4 py-2.5 last:border-b-0">
            <PersonAvatar row={row} />
            <div className="min-w-0 flex-1">
                <div className="flex items-baseline gap-3">
                    <button
                        className="text-app-label min-w-0 truncate text-start font-medium outline-none after:absolute after:inset-0 focus-visible:underline"
                        data-recurring-opener={row.account.id}
                        onClick={() => onOpen(row)}
                        type="button"
                    >
                        {row.account.name}
                    </button>
                    <span className="dash-figure text-app-label ms-auto shrink-0 font-medium tabular-nums">
                        {money(item.left, row.account.currency)}
                    </span>
                </div>
                <div className="text-muted-foreground text-app-caption mt-0.5 flex min-w-0 items-center gap-2 leading-5">
                    <span className={`min-w-0 wrap-anywhere ${item.late || item.behind > 0 ? "text-app-warn" : ""}`}>
                        {side} · {due}
                    </span>
                    <span className="dash-figure ms-auto shrink-0 tabular-nums">{percent}%</span>
                </div>
            </div>
            <span className="relative z-10 shrink-0">
                <DebtMenu next={askOf(item)} row={row} />
            </span>
        </div>
    );
}

function CompactRows({
    onOpen,
    rows,
    sort,
    tab,
    today,
}: {
    onOpen: (row: DebtRow) => void;
    rows: readonly DueRow[];
    sort: Sort;
    tab: Tab;
    today: string;
}) {
    const shown = useSections(rows, sort, tab, today).filter((section) => section.rows.length > 0);
    return (
        <div>
            {shown.map((section) => (
                <section key={section.key}>
                    <div className={GROUP}>
                        {section.label} · {section.rows.length}
                    </div>
                    {section.rows.map((item) => (
                        <CompactRow item={item} key={item.account.account.id} onOpen={onOpen} />
                    ))}
                </section>
            ))}
        </div>
    );
}

function TabBar({ counts, onTab, tab }: { counts: Record<Tab, number | null>; onTab: (tab: Tab) => void; tab: Tab }) {
    const { tabs, v2 } = useIntlayer("dashboard-debts");
    const labels: Record<Tab, ReactNode> = {
        open: v2.open,
        owesYou: tabs.owesYou,
        settled: tabs.settled,
        youOwe: tabs.youOwe,
    };
    const [revealRoot, revealList] = useTabReveal(tab);
    return (
        <Tabs
            className="min-w-0 max-sm:w-full sm:flex-1"
            onValueChange={(next: Tab) => onTab(next)}
            ref={revealRoot}
            value={tab}
            variant="segmented"
        >
            <Tabs.List {...revealList} aria-label={v2.open.value} className="max-w-full overflow-x-auto">
                {TABS.map((each) => (
                    <Tabs.Trigger key={each} value={each}>
                        {labels[each]}
                        {counts[each] === null ? null : (
                            <span className="dash-figure text-muted-foreground text-app-caption tabular-nums">
                                {counts[each]}
                            </span>
                        )}
                    </Tabs.Trigger>
                ))}
            </Tabs.List>
        </Tabs>
    );
}

function SortChip({ onSort, sort }: { onSort: (sort: Sort) => void; sort: Sort }) {
    const { v2 } = useIntlayer("dashboard-debts");
    const current = sort === "due" ? v2.byDueDate : v2.byWhoOwes;
    return (
        <Menu>
            <Menu.Trigger
                render={<Button className="text-muted-foreground ms-auto shrink-0" size="sm" variant="ghost" />}
            >
                <Glyph icon={Sorting05Icon} size={16} />
                {current}
                <Glyph icon={ArrowDown01Icon} size={14} />
            </Menu.Trigger>
            <MenuContent align="end" className="w-52">
                <Menu.Item onClick={() => onSort("due")}>{v2.byDueDate}</Menu.Item>
                <Menu.Item onClick={() => onSort("who")}>{v2.byWhoOwes}</Menu.Item>
            </MenuContent>
        </Menu>
    );
}

function EmptyTab({ counts, onTab, tab }: { counts: Record<Tab, number | null>; onTab: (tab: Tab) => void; tab: Tab }) {
    const { columns, detail, empty, tabs, v2 } = useIntlayer("dashboard-debts");
    const fallback: Tab = TABS.find((each) => each !== tab && (counts[each] ?? 0) > 0) ?? "open";
    const labels: Record<Tab, ReactNode> = {
        open: v2.open,
        owesYou: tabs.owesYou,
        settled: tabs.settled,
        youOwe: tabs.youOwe,
    };
    const label = labels[fallback];
    return (
        <EmptyList
            action={
                <Button onClick={() => onTab(fallback)} variant="secondary">
                    {label}
                </Button>
            }
            body={empty.tabLine}
            columns={[
                { bar: "w-36", lead: true },
                { bar: "w-14" },
                { bar: "w-24" },
                { bar: "w-16" },
                { align: "end", bar: "w-20" },
            ]}
            head={[columns.name, columns.type, detail.paidBack, v2.columns.due, v2.columns.left]}

            title={empty.tabTitle}
        />
    );
}

function DebtsTable({
    counts,
    enter,
    enterIds,
    onOpen,
    onSort,
    onTab,
    rows,
    selected,
    sort,
    net,
    tab,
    today,
}: {
    counts: Record<Tab, number | null>;
    enter: boolean;
    enterIds: ReadonlySet<string>;
    net: number;
    onOpen: (row: DebtRow) => void;
    onSort: (sort: Sort) => void;
    onTab: (tab: Tab) => void;
    rows: readonly DueRow[];
    selected: string | null;
    sort: Sort;
    tab: Tab;
    today: string;
}) {
    const { columns, detail, kpi, v2 } = useIntlayer("dashboard-debts");
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    return (
        <Frame className="app-rise-in min-w-0 flex-1" variant="plain">
            <Frame.Panel className={`rounded-app-xl ${TABLE}`}>
                <div className="border-border flex min-h-14 flex-wrap items-center gap-2 border-b px-4 py-2">
                    <TabBar counts={counts} onTab={onTab} tab={tab} />
                    {tab === "settled" ? null : <SortChip onSort={onSort} sort={sort} />}
                </div>
                <div data-motion="dissolve" key={`${tab}-${sort}`}>
                    {rows.length === 0 ? (
                        <EmptyTab counts={counts} onTab={onTab} tab={tab} />
                    ) : (
                        <>
                            <div className="hidden @[36rem]:block">
                                <DataTable
                                    head={[
                                        columns.name,
                                        columns.type,
                                        detail.paidBack,
                                        v2.columns.due,
                                        v2.columns.left,
                                        "",
                                    ]}
                                    numbers={1}
                                >
                                    <TableBody
                                        enter={enter}
                                        enterIds={enterIds}
                                        onOpen={onOpen}
                                        rows={rows}
                                        selected={selected}
                                        sort={sort}
                                        tab={tab}
                                        today={today}
                                    />
                                </DataTable>
                            </div>
                            <div className="@[36rem]:hidden">
                                <CompactRows onOpen={onOpen} rows={rows} sort={sort} tab={tab} today={today} />
                            </div>
                        </>
                    )}
                </div>
                <div className="border-border flex items-center justify-between gap-3 border-t px-4 py-3 xl:hidden @[42rem]:hidden">
                    <span className="text-muted-foreground text-app-label">{kpi.net}</span>
                    <span className={`dash-figure text-app-label font-medium tabular-nums ${toneOf(net)}`}>
                        {money(net, ledger.currency, "always")}
                    </span>
                </div>
            </Frame.Panel>
        </Frame>
    );
}

function EmptyDebts() {
    const { columns, detail, empty, newDebt, somethingIOwe, v2 } = useIntlayer("dashboard-debts");
    const { open } = useDebtFlows();
    return (
        <EmptyList
            action={
                <>
                    <Button onClick={() => open({ kind: "owe" })} variant="outline">
                        <Glyph icon={Add01Icon} size={16} />
                        {somethingIOwe}
                    </Button>
                    <Button onClick={() => open({ kind: "new", personId: null, verb: "borrowed" })} variant="secondary">
                        <Glyph icon={Add01Icon} size={16} />
                        {newDebt}
                    </Button>
                </>
            }
            body={empty.line}
            columns={[
                { bar: "w-36", lead: true },
                { bar: "w-14" },
                { bar: "w-24" },
                { bar: "w-16" },
                { align: "end", bar: "w-20" },
            ]}
            head={[columns.name, columns.type, detail.paidBack, v2.columns.due, v2.columns.left]}

            title={empty.title}
        />
    );
}

function EmptyCard() {
    const [tab, setTab] = useState<Tab>("open");
    return (
        <Frame className="app-rise-in min-w-0 flex-1" variant="plain">
            <Frame.Panel className={`rounded-app-xl ${TABLE}`}>
                <div className="border-border flex min-h-14 items-center gap-2 border-b px-4 py-2">
                    <TabBar counts={EMPTY_COUNTS} onTab={setTab} tab={tab} />
                </div>
                <EmptyDebts />
            </Frame.Panel>
        </Frame>
    );
}

/** Its own hook so the rows are cached between ledger changes, before the list's state reads them. */
function useDueRows(model: DebtsModel) {
    const { ledger } = useDashboard();
    return dueRows(ledger, openRowsOf(model), ledger.today);
}

function DebtsList({ search, setSearch }: { search: DebtsSearch; setSearch: SetDebtsSearch }) {
    const { newDebt, somethingIOwe, title, v2 } = useIntlayer("dashboard-debts");
    const { model } = useDebts();
    const { ledger } = useDashboard();
    const { open } = useDebtFlows();
    const navigate = useNavigate();
    const date = useDateFormat();
    const due = useDueRows(model);
    const [step, setStep] = useState<1 | -1 | undefined>(undefined);
    const [sort, setSort] = useState<Sort>("due");
    // Rows animate in once. A screen that mounts empty adopts the rows its first fill brings,
    // so a sync that fills it still reveals them.
    const [enterIds, setEnterIds] = useState<ReadonlySet<string> | null>(() =>
        due.length > 0 ? new Set(due.map((item) => item.account.account.id)) : null
    );
    const [enter, setEnter] = useState(true);
    useOnChange([due], ([next]) => {
        if (enterIds !== null || next.length === 0) {
            return undefined;
        }
        setEnterIds(new Set(next.map((item) => item.account.account.id)));
        return undefined;
    });
    const settled = settledRows(model.settled);
    // A link can name a settled debt, so resolve it everywhere and open the tab that shows it.
    const tabOf = (id: string | undefined): Tab | null => {
        if (id === undefined) {
            return null;
        }
        if (settled.some((item) => item.account.account.id === id)) {
            return "settled";
        }
        const item = due.find((each) => each.account.account.id === id);
        if (!item) {
            return null;
        }
        return item.account.card && item.account.standing === "owesYou" ? "owesYou" : "open";
    };
    // A debt link that names nothing (or was deleted) is cleared rather than left in the URL.
    const resolvedTab = tabOf(search.debt);
    const clearStale = (): undefined => {
        if (search.debt !== undefined && resolvedTab === null) {
            setSearch({ debt: null }, { replace: true });
        }
        return undefined;
    };
    useOnMount(clearStale);
    useOnChange([search.debt, resolvedTab], clearStale);
    // A tab shows every row the dock may step through, cards included.
    const rowsInTab = (which: Tab): DueRow[] => rowsIn(which, due, settled);
    const preferredTab: Tab = TABS.find((each) => each === search.tab) ?? "open";
    // A debt resolves its own tab in the same render, so Back to a settled row never flashes Open first.
    const tab =
        resolvedTab !== null && !rowsInTab(preferredTab).some((item) => item.account.account.id === search.debt)
            ? resolvedTab
            : preferredTab;
    // A paid-off card has no row in any tab, so it must not hide the empty state.
    const empty = due.length + settled.length === 0;
    const counts: Record<Tab, number | null> = empty
        ? EMPTY_COUNTS
        : {
              open: rowsInTab("open").length,
              owesYou: rowsInTab("owesYou").length,
              settled: rowsInTab("settled").length,
              youOwe: rowsInTab("youOwe").length,
          };
    const dockRows = rowsInTab(tab);
    const openRow =
        search.debt === undefined ? null : (dockRows.find((item) => item.account.account.id === search.debt) ?? null);
    const nextDue = nextPayment(due, ledger.today);
    const subline = nextDue?.day
        ? v2.nextPayment({
              day: date.weekdayLong(nextDue.day).split(",")[0] ?? "",
              name: nextDue.name,
          })
        : undefined;
    const openDebt = (row: DebtRow) => {
        if (row.card) {
            navigate({
                params: { accountId: row.account.id },
                to: "/accounts/$accountId",
            });
            return;
        }
        setStep(undefined);
        setSearch({ debt: row.account.id });
    };
    const order = rowSections(dockRows, sort, tab === "settled", ledger.today).flatMap((section) =>
        section.rows.map((item) => item.account.account.id)
    );
    const at = openRow ? order.indexOf(openRow.account.account.id) : -1;
    const onStep =
        order.length > 1 && at !== -1
            ? (by: 1 | -1) => {
                  const id = order[(at + by + order.length) % order.length];
                  if (id) {
                      setStep(by === 1 ? 1 : -1);
                      setSearch({ debt: id }, { replace: true });
                  }
              }
            : null;
    const close = () => {
        setStep(undefined);
        setSearch({ debt: null });
    };
    return (
        <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6 sm:pb-6">
            <div className="flex min-w-0 flex-col gap-4.5">
                <PageBar subline={subline} title={title}>
                    <div className="flex min-w-0 flex-wrap items-center justify-end gap-2">
                        <Button onClick={() => open({ kind: "owe" })} size="sm" variant="outline">
                            {somethingIOwe}
                        </Button>
                        <Button onClick={() => open({ kind: "new", personId: null, verb: "borrowed" })} size="sm">
                            {newDebt}
                        </Button>
                    </div>
                </PageBar>
                <Kpis model={model} />
                <div
                    className={`grid min-w-0 grid-cols-1 gap-4.5 ${due.length || openRow ? "xl:grid-cols-[1.9fr_1fr]" : ""}`}
                >
                    <div className="@container flex min-w-0 flex-col gap-4.5">
                        {empty ? (
                            <EmptyCard />
                        ) : (
                            <DebtsTable
                                counts={counts}
                                enter={enter}
                                enterIds={enterIds ?? EMPTY_IDS}
                                net={netOf(model)}
                                onOpen={openDebt}
                                onSort={(next) => {
                                    setEnter(false);
                                    setSort(next);
                                }}
                                onTab={(next) => {
                                    setEnter(false);
                                    setStep(undefined);
                                    const keepsDock =
                                        openRow !== null &&
                                        rowsInTab(next).some(
                                            (item) => item.account.account.id === openRow.account.account.id
                                        );
                                    // The tab and the cleared dock are one navigation, so no frame draws them apart.
                                    setSearch(
                                        { debt: keepsDock ? openRow.account.account.id : null, tab: next },
                                        { replace: true }
                                    );
                                }}
                                rows={dockRows}
                                selected={openRow?.account.account.id ?? null}
                                sort={sort}
                                tab={tab}
                                today={ledger.today}
                            />
                        )}
                    </div>
                    <DebtsSidebar
                        due={due}
                        onClose={close}
                        onStep={onStep}
                        openRow={openRow}
                        position={openRow && at !== -1 ? v2.position({ at: at + 1, total: order.length }) : null}
                    />
                </div>
            </div>
            <DebtDock
                onClose={close}
                onStep={onStep}
                position={openRow && at !== -1 ? v2.position({ at: at + 1, total: order.length }) : null}
                row={openRow}
                step={step}
            />
        </main>
    );
}

function DebtsSidebar({
    due,
    onClose,
    onStep,
    openRow,
    position,
}: {
    due: readonly DueRow[];
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    openRow: DueRow | null;
    position: string | null;
}) {
    const surface = useRef<HTMLElement>(null);
    const docked = useDocked();
    useDockedKeys({ active: docked && openRow !== null, onClose, onStep, surface });
    return (
        <aside
            className="flex min-w-0 flex-col gap-4.5 xl:sticky xl:top-0 xl:max-h-dvh xl:self-start xl:overflow-y-auto"
            ref={surface}
        >
            {due.length > 0 ? <MonthFlows rows={due} /> : null}
            {docked && openRow ? (
                <section
                    className="app-rise-in rounded-app-xl bg-card hidden shrink-0 overflow-hidden border xl:block"
                    key={openRow.account.account.id}
                >
                    <PanelBar
                        docked
                        more={<DetailMenu row={openRow.account} />}
                        onClose={onClose}
                        onStep={onStep}
                        position={position ?? ""}
                        title={openRow.account.account.name}
                    />
                    <PersonSummary item={openRow} />
                </section>
            ) : null}
        </aside>
    );
}

export function DebtsScreen({
    search = EMPTY_SEARCH,
    setSearch = NOOP,
}: {
    search?: DebtsSearch;
    setSearch?: SetDebtsSearch;
}) {
    return (
        <DebtFlowsProvider>
            <DebtsList search={search} setSearch={setSearch} />
        </DebtFlowsProvider>
    );
}
