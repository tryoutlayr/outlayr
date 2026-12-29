import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import type { ScheduleState } from "@outlayr/money/schedule";
import { Fragment, useId } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { RecurringModel, Schedule } from "@/lib/recurring";
import { remember } from "@/lib/remember";
import { rowMark } from "@/lib/row-mark";
import { useUrlText } from "@/lib/url-text";
import { cn } from "@/lib/utils";

import { Glyph } from "../accounts/glyph";
import { RowMark } from "../row-mark";
import { ScheduleAmount, lateDays } from "./detail";
import type { ScheduleActions } from "./menu";
import { ScheduleMenu } from "./menu";
import { useAccountName, useCategoryLook, useChargeMoney, useDay, useRepeatText } from "./parts";
import { ROW_HEAD, ROW_WRAP } from "./row-style";
import { ALL_SORTS } from "./search";
import type { AllSort, RecurringSearch, SetRecurringSearch } from "./search";
import { Foot } from "./upcoming";
import { useRowKeys } from "./use-row-keys";

const STATES: readonly ScheduleState[] = ["active", "paused", "stopped"];
const ALL = "__all__";
const DASH = "–";

/** The day a schedule is next worth looking at: a charge due today first, else the next one. */
export const nextDayOf = (schedule: Schedule, today: string) =>
    schedule.due.find((charge) => charge.day === today)?.day ?? schedule.next?.day ?? null;

function GroupRow({ children, count, id }: { children: ReactNode; count: number; id: string }) {
    return (
        <TableRow
            data-flow={id}
            className="border-app-rule flex h-8 items-center justify-between border-b px-2 hover:bg-transparent has-[+[data-lit=true]]:border-b-transparent"
        >
            <TableCell className="text-muted-foreground text-app-caption flex h-8 w-full items-center justify-between px-0 py-0 font-medium">
                <span>{children}</span>
                <span className="dash-figure font-normal">{count}</span>
            </TableCell>
        </TableRow>
    );
}

function FilterField({ children, id, label }: { children: ReactNode; id: string; label: ReactNode }) {
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            <label className="text-app-label text-muted-foreground font-medium" htmlFor={id}>
                {label}
            </label>
            {children}
        </div>
    );
}

function FilterSelect({
    allLabel,
    id,
    label,
    onPick,
    options,
    value,
}: {
    allLabel?: string;
    id: string;
    label: string;
    onPick: (value: string | null) => void;
    options: readonly { label: string; value: string }[];
    value: string | undefined;
}) {
    const items = allLabel === undefined ? options : [{ label: allLabel, value: ALL }, ...options];
    return (
        <Select
            items={items}
            onValueChange={(next) => {
                if (next !== null) {
                    onPick(next === ALL ? null : next);
                }
            }}
            value={value ?? ALL}
        >
            <SelectTrigger aria-label={label} className="w-full" id={id}>
                <SelectValue />
            </SelectTrigger>
            <SelectContent className="w-(--anchor-width) max-w-[min(22rem,var(--available-width))]">
                {items.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                        {item.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}

const repeatKey = (schedule: Schedule) => `${schedule.chain.type}:${schedule.chain.every}`;

const unique = <Item extends { value: string }>(items: Item[]) => [
    ...new Map(items.map((item) => [item.value, item])).values(),
];

/** What All shows, in group order: the screen steps through this same list. */
interface AllQuery {
    locale: string;
    model: RecurringModel;
    search: RecurringSearch;
    sort: AllSort;
    today: string;
}

const allMemo = new WeakMap<RecurringModel, Map<string, Schedule[]>>();

/** Kept per model and filter: compiled callers also key this on the open item, so stepping must not refilter. */
export function allSchedules(query: AllQuery): Schedule[] {
    const { locale, model, search, sort, today } = query;
    const memo = allMemo.get(model) ?? new Map<string, Schedule[]>();
    allMemo.set(model, memo);
    const key = JSON.stringify([locale, sort, today, search.q, search.account, search.category, search.repeats]);
    return remember(memo, key, () => filterSchedules(query));
}

function filterSchedules({ locale, model, search, sort, today }: AllQuery): Schedule[] {
    const query = (search.q ?? "").trim().toLocaleLowerCase(locale);
    const shown = model.schedules.filter(
        (schedule) =>
            (query === "" ||
                schedule.name.toLocaleLowerCase(locale).includes(query) ||
                (schedule.seed.details ?? "").toLocaleLowerCase(locale).includes(query)) &&
            (search.account === undefined || schedule.seed.accountId === search.account) &&
            (search.category === undefined || schedule.seed.categoryId === search.category) &&
            (search.repeats === undefined || repeatKey(schedule) === search.repeats)
    );
    const order = (a: Schedule, b: Schedule) => {
        if (sort === "amount") {
            return b.worth - a.worth;
        }
        if (sort === "perMonth") {
            return b.perMonth - a.perMonth;
        }
        if (sort === "name") {
            return a.name.localeCompare(b.name, locale);
        }
        return (nextDayOf(a, today) ?? "9").localeCompare(nextDayOf(b, today) ?? "9");
    };
    return STATES.flatMap((state) => shown.filter((schedule) => schedule.state === state).toSorted(order));
}

const ALL_GRID =
    "grid items-center gap-3 px-2 @max-[47.99rem]:grid-cols-[minmax(0,1fr)_auto_2rem] @max-[47.99rem]:py-3 @min-[47.99rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)_2rem] @min-[56rem]:grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1fr)_2rem]";

export function AllTable({
    actions,
    model,
    panelOpen,
    search,
    setSearch,
    sort,
}: {
    actions: ScheduleActions;
    model: RecurringModel;
    panelOpen: boolean;
    search: RecurringSearch;
    setSearch: SetRecurringSearch;
    sort: AllSort;
}) {
    useRowKeys(!panelOpen);
    const copy = useIntlayer("dashboard-recurring");
    const { ledger } = useDashboard();
    const { locale } = useLocale();
    const days = useDay();
    const repeat = useRepeatText();
    const accountName = useAccountName();
    const categoryLook = useCategoryLook();
    const cash = useChargeMoney();
    const id = useId();
    const [text, setText] = useUrlText(search.q ?? "", (q) => setSearch({ q }, { replace: true }));
    const rows = allSchedules({ locale, model, search, sort, today: ledger.today });
    const accounts = unique(
        model.schedules.flatMap((schedule) =>
            schedule.seed.accountId === null
                ? []
                : [{ label: accountName(schedule.seed.accountId), value: schedule.seed.accountId }]
        )
    );
    const categories = unique(
        model.schedules.flatMap((schedule) => {
            const category = categoryLook(schedule.seed.categoryId);
            return category ? [{ label: category.name, value: category.id }] : [];
        })
    );
    const repeats = unique(
        model.schedules.map((schedule) => ({
            label: repeat.short(schedule.chain.type, schedule.chain.every),
            value: repeatKey(schedule),
        }))
    );
    const sortItems = ALL_SORTS.map((each) => ({ label: copy.all.sort[each].value, value: each }));
    const groups = STATES.map((state) => ({
        rows: rows.filter((schedule) => schedule.state === state),
        state,
    })).filter((group) => group.rows.length > 0);
    const count = (state: ScheduleState) => model.schedules.filter((schedule) => schedule.state === state).length;
    const perMonth = rows
        .filter((schedule) => !schedule.seed.income)
        .reduce((sum, schedule) => sum + schedule.perMonth, 0);
    const noteOf = (schedule: Schedule) => {
        if (schedule.state !== "active") {
            return { late: false, text: copy.groups[schedule.state] };
        }
        const missed = schedule.due.filter((charge) => charge.day < ledger.today);
        const latest = missed.at(-1);
        if (latest !== undefined) {
            return {
                late: true,
                text: copy.timeline.daysLate({ count: lateDays(latest.day, ledger.today) }),
            };
        }
        if (schedule.due.some((charge) => charge.day === ledger.today)) {
            return { late: false, text: copy.groups.today };
        }
        return { late: false, text: categoryLook(schedule.seed.categoryId)?.name ?? null };
    };
    return (
        <div className="relative isolate flex min-w-0 flex-col" data-recurring-list ref={rowMark} tabIndex={-1}>
            <RowMark />
            <div className="border-app-rule grid grid-cols-1 gap-3 border-b py-3 @min-[34rem]:grid-cols-2 @min-[56rem]:grid-cols-[minmax(0,1.3fr)_repeat(4,minmax(0,1fr))]">
                <FilterField id={`${id}-search`} label={copy.all.searchLabel}>
                    <InputGroup>
                        <InputGroupAddon className="ps-3">
                            <Glyph icon={Search01Icon} className="text-muted-foreground" size={16} />
                        </InputGroupAddon>
                        <InputGroupInput
                            aria-label={copy.all.search.value}
                            id={`${id}-search`}
                            onChange={(event) => setText(event.target.value)}
                            placeholder={copy.all.search.value}
                            type="search"
                            value={text}
                        />
                    </InputGroup>
                </FilterField>
                <FilterField id={`${id}-account`} label={copy.all.account}>
                    <FilterSelect
                        allLabel={copy.all.anyAccount.value}
                        id={`${id}-account`}
                        label={copy.all.account.value}
                        onPick={(account) => setSearch({ account })}
                        options={accounts}
                        value={search.account}
                    />
                </FilterField>
                <FilterField id={`${id}-category`} label={copy.all.category}>
                    <FilterSelect
                        allLabel={copy.all.anyCategory.value}
                        id={`${id}-category`}
                        label={copy.all.category.value}
                        onPick={(category) => setSearch({ category })}
                        options={categories}
                        value={search.category}
                    />
                </FilterField>
                <FilterField id={`${id}-repeats`} label={copy.all.repeats}>
                    <FilterSelect
                        allLabel={copy.all.anyRepeat.value}
                        id={`${id}-repeats`}
                        label={copy.all.repeats.value}
                        onPick={(value) => setSearch({ repeats: value })}
                        options={repeats}
                        value={search.repeats}
                    />
                </FilterField>
                <FilterField id={`${id}-sort`} label={copy.all.sortBy}>
                    <Select
                        items={sortItems}
                        onValueChange={(next) => {
                            if (next !== null) {
                                setSearch({ sort: next === "next" ? null : next });
                            }
                        }}
                        value={sort}
                    >
                        <SelectTrigger aria-label={copy.all.sortBy.value} className="w-full" id={`${id}-sort`}>
                            <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="w-(--anchor-width) max-w-[min(22rem,var(--available-width))]">
                            {sortItems.map((item) => (
                                <SelectItem key={item.value} value={item.value}>
                                    {item.label}
                                </SelectItem>
                            ))}
                        </SelectContent>
                    </Select>
                </FilterField>
            </div>
            {groups.length === 0 ? (
                <Empty className="gap-3 border-0 p-0 py-24" data-flow="none">
                    <EmptyHeader className="gap-2">
                        <EmptyTitle className="text-app-heading font-semibold tracking-tight">
                            {copy.all.noMatch}
                        </EmptyTitle>
                        <EmptyDescription className="text-app-label text-muted-foreground max-w-[380px]">
                            {copy.all.noMatchDetail}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent>
                        <Button
                            onClick={() => setSearch({ account: null, category: null, q: null, repeats: null })}
                            size="sm"
                            type="button"
                            variant="outline"
                        >
                            {copy.all.clear}
                        </Button>
                    </EmptyContent>
                </Empty>
            ) : (
                <div className="@container w-full min-w-0" data-flow="table">
                    <Table className="block w-full">
                        <TableHeader className="block">
                            <TableRow
                                className={cn(
                                    ALL_GRID,
                                    "text-muted-foreground text-app-caption h-9 border-0 hover:bg-transparent"
                                )}
                            >
                                <TableHead className="text-app-caption! h-9 px-0 font-medium">
                                    {copy.columns.name}
                                </TableHead>
                                <TableHead className="text-app-caption! h-9 px-0 font-medium @max-[56rem]:hidden">
                                    {copy.columns.account}
                                </TableHead>
                                <TableHead className="text-app-caption! h-9 px-0 font-medium @max-[56rem]:hidden">
                                    {copy.columns.repeats}
                                </TableHead>
                                <TableHead className="text-app-caption! h-9 px-0 font-medium @max-[47.99rem]:hidden">
                                    {copy.columns.nextDate}
                                </TableHead>
                                <TableHead align="end" className="text-app-caption! h-9 px-0 font-medium">
                                    {copy.columns.amount}
                                </TableHead>
                                <TableHead
                                    align="end"
                                    className="text-app-caption! h-9 px-0 font-medium @max-[47.99rem]:hidden"
                                >
                                    {copy.columns.perMonth}
                                </TableHead>
                                <TableHead className="h-9 px-0" />
                            </TableRow>
                        </TableHeader>
                        <TableBody className="block">
                            {STATES.map((state) => {
                                const group = groups.find((each) => each.state === state);
                                if (!group) {
                                    return null;
                                }
                                return (
                                    <Fragment key={state}>
                                        {state === "active" ? null : (
                                            <GroupRow count={group.rows.length} id={state}>
                                                {copy.groups[state]}
                                            </GroupRow>
                                        )}
                                        {group.rows.map((schedule) => {
                                            const next = nextDayOf(schedule, ledger.today);
                                            const selected = search.item === schedule.id;
                                            const note = noteOf(schedule);
                                            let when: ReactNode;
                                            if (schedule.state === "active" && next !== null) {
                                                when = (
                                                    <span className="dash-figure">{days.day(next, ledger.today)}</span>
                                                );
                                            } else if (schedule.state === "active") {
                                                when = <span className="text-muted-foreground">{DASH}</span>;
                                            } else {
                                                when = (
                                                    <span className="text-muted-foreground">
                                                        {copy.groups[schedule.state]}
                                                    </span>
                                                );
                                            }
                                            return (
                                                <TableRow
                                                    className={cn(
                                                        ROW_WRAP,
                                                        ALL_GRID,
                                                        ROW_HEAD,
                                                        "min-h-[62px] py-2 has-[+[data-lit=true]]:border-b-transparent",
                                                        schedule.state !== "active" && "text-muted-foreground"
                                                    )}
                                                    data-flow={schedule.id}
                                                    data-lit={selected || undefined}
                                                    data-row-head
                                                    key={schedule.id}
                                                >
                                                    <TableCell className="min-w-0 px-0 py-0 align-middle">
                                                        <button
                                                            aria-current={selected ? "true" : undefined}
                                                            className="flex w-full min-w-0 flex-col gap-0.5 text-start outline-none after:absolute after:inset-0"
                                                            data-recurring-opener={schedule.id}
                                                            data-row-main
                                                            onClick={() => actions.open(schedule, schedule.id)}
                                                            type="button"
                                                        >
                                                            <span className="text-app-body text-app-ink block min-w-0 font-medium wrap-anywhere whitespace-normal">
                                                                {schedule.name}
                                                            </span>
                                                            {note.text === null ? null : (
                                                                <span
                                                                    className={cn(
                                                                        "text-app-caption block truncate",
                                                                        note.late
                                                                            ? "text-app-danger-text"
                                                                            : "text-muted-foreground"
                                                                    )}
                                                                >
                                                                    {note.text}
                                                                </span>
                                                            )}
                                                        </button>
                                                    </TableCell>
                                                    <TableCell className="text-muted-foreground text-app-label truncate px-0 py-0 align-middle @max-[56rem]:hidden">
                                                        {accountName(schedule.seed.accountId)}
                                                    </TableCell>
                                                    <TableCell className="text-muted-foreground text-app-label truncate px-0 py-0 align-middle @max-[56rem]:hidden">
                                                        {repeat.short(schedule.chain.type, schedule.chain.every)}
                                                    </TableCell>
                                                    <TableCell className="text-app-label px-0 py-0 align-middle @max-[47.99rem]:hidden">
                                                        {when}
                                                    </TableCell>
                                                    <TableCell align="end" className="px-0 py-0 align-middle">
                                                        <span className="flex flex-col items-end">
                                                            <ScheduleAmount
                                                                className={cn(
                                                                    "text-app-body font-medium",
                                                                    schedule.state !== "active" &&
                                                                        "text-muted-foreground"
                                                                )}
                                                                schedule={schedule}
                                                            />
                                                            <span className="text-muted-foreground text-app-caption mt-0.5 block font-normal @min-[47.99rem]:hidden">
                                                                <span className="font-sans">
                                                                    {copy.columns.perMonth}{" "}
                                                                </span>
                                                                {schedule.state === "active" && !schedule.unvalued
                                                                    ? cash.plain(schedule.perMonth)
                                                                    : DASH}
                                                            </span>
                                                        </span>
                                                    </TableCell>
                                                    <TableCell
                                                        align="end"
                                                        className="dash-figure text-app-body px-0 py-0 align-middle @max-[47.99rem]:hidden"
                                                    >
                                                        {schedule.state === "active" && !schedule.unvalued ? (
                                                            cash.plain(schedule.perMonth)
                                                        ) : (
                                                            <span className="text-muted-foreground">{DASH}</span>
                                                        )}
                                                    </TableCell>
                                                    <TableCell className="relative z-10 flex justify-end px-0 py-0 align-middle">
                                                        <ScheduleMenu actions={actions} schedule={schedule} />
                                                    </TableCell>
                                                </TableRow>
                                            );
                                        })}
                                    </Fragment>
                                );
                            })}
                        </TableBody>
                    </Table>
                </div>
            )}
            {groups.length === 0 ? null : (
                <Foot>
                    <span>{copy.all.footer({ active: String(count("active")), paused: String(count("paused")) })}</span>
                    <span className="ms-auto flex items-center gap-2">
                        <span>{copy.fields.perMonth}</span>
                        <span className="dash-figure text-foreground font-medium">{cash.plain(perMonth)}</span>
                    </span>
                    <span className="flex items-center gap-2">
                        <span>{copy.fields.perYear}</span>
                        <span className="dash-figure text-foreground font-medium">{cash.plain(perMonth * 12)}</span>
                    </span>
                </Foot>
            )}
        </div>
    );
}
