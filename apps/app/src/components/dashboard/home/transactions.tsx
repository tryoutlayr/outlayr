import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { searchPatch } from "@/components/dashboard/shell/filters";
import type { DashboardSearch } from "@/components/dashboard/shell/filters";
import { dayRunsOf } from "@/components/dashboard/transactions/model";
import type { PageSearch } from "@/components/dashboard/transactions/search";
import { FeeTile, MerchantTile, TransferTile } from "@/components/ledger/tiles";
import { Button, buttonVariants } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyTitle } from "@/components/ui/empty";
import { Separator } from "@/components/ui/separator";
import { Tabs, TabsContent, TabsList, TabsPanels, TabsTrigger } from "@/components/ui/tabs";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { photoSrc } from "@/lib/photo-src";
import { cn } from "@/lib/utils";

import { catalogOf } from "./catalog";
import { staggerStyle, useCategoryName, useDateFormat } from "./format";
import type { SetupState } from "./model";
import { figureOf, foldFees, keyOf, viewRows } from "./rows";
import type { FoldedRow, TransactionSort } from "./rows";

const ROWS_SHOWN = 6;
const LONG_FEE = 8;
const TABS = ["all", "expenses", "incomeTab"] as const;
type Tab = (typeof TABS)[number];
const isTab = (value: unknown): value is Tab => TABS.some((each) => each === value);
const TYPE_OF = { expenses: "expenses", incomeTab: "income" } as const;
const SORTS: readonly TransactionSort[] = ["newest", "oldest", "largest"];

function netTone(net: number) {
    if (net > 0) {
        return "text-app-income";
    }
    if (net < 0) {
        return "text-app-spend";
    }
    return "text-app-muted";
}

const SUB = "dash-figure text-app-caption text-app-muted";
const NAME_LINK =
    "text-app-label text-app-ink min-w-0 font-medium outline-none after:absolute after:inset-0 after:content-[''] focus-visible:underline";
const SORT_TRIGGER =
    "text-app-label text-app-ink hover:text-app-tint inline-flex cursor-pointer items-center gap-1 rounded-app-xs border-0 bg-transparent p-0 font-medium outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-tint";
const SORT_ROW =
    "group/dropdown-menu-item data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-label relative flex min-h-8.5 cursor-default items-center gap-3 px-2 py-1.5 outline-hidden select-none [&_svg]:pointer-events-none [&_svg]:shrink-0";
const ROW = "app-home-row-in relative grid min-h-9 items-center gap-x-2 gap-y-1 py-1.5 @4xl:items-start @4xl:gap-x-4";
const ROW_GRID_WITH_ACCOUNT = "grid-cols-[minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1fr)_8.75rem_6.875rem_6.25rem]";
const ROW_GRID_NO_ACCOUNT = "grid-cols-[minmax(0,1fr)_auto] @4xl:grid-cols-[minmax(0,1fr)_8.75rem_6.25rem]";

export function Transactions({ quiet, setup }: { quiet: boolean; setup: SetupState | null }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { empty } = useIntlayer("dashboard-ledger");
    const { open } = useAccountFlows();
    const { setup: setupCopy, transactions: copy } = useIntlayer("dashboard-home");
    const date = useDateFormat();
    const [tab, setTab] = useState<Tab>("all");
    const [sort, setSort] = useState<TransactionSort>("newest");
    const folded = foldFees(
        viewRows(
            { ...ledger.spending, transfers: ledger.transfers },
            { accounts: filters.accounts, categories: filters.categories, period: filters.range },
            sort === "largest" ? "newest" : sort
        ).filter((row) => tab === "all" || ("income" in row && row.income === (tab === "incomeTab")))
    );
    const every =
        sort === "largest"
            ? folded.toSorted((a, b) => figureOf(ledger, b).amount - figureOf(ledger, a).amount || b.at - a.at)
            : folded;
    const search = {
        ...searchPatch({ accounts: filters.accounts, categories: filters.categories, period: filters.period.key }),
        from: filters.choice ? filters.range.from : undefined,
        to: filters.choice ? filters.range.to : undefined,
        type: tab === "all" ? undefined : TYPE_OF[tab],
    };
    const current = periodOf(filters.currentKey, ledger.firstDayOfMonth);
    const month = date.month(current.key);
    const monthTitle = `${month.charAt(0).toLocaleUpperCase()}${month.slice(1)}`;
    const filtered = filters.accounts.length > 0 || filters.categories.length > 0;

    if (quiet) {
        let action = (
            <Button onClick={() => setFilters({ period: null, range: null })} type="button" variant="outline">
                {copy.backTo({ month: monthTitle })}
            </Button>
        );
        if (filtered) {
            action = (
                <Button onClick={() => setFilters({ accounts: [], categories: [] })} type="button" variant="outline">
                    {empty.clearAll}
                </Button>
            );
        } else if (filters.range.key === filters.currentKey) {
            action = (
                <Button onClick={() => open({ kind: "entry" })} type="button" variant="outline">
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                    {add.entry}
                </Button>
            );
        }
        return (
            <section className="min-w-0">
                <h2 className="text-app-compact font-semibold">{copy.title}</h2>
                <Empty className="py-10">
                    <EmptyHeader>
                        <EmptyTitle className="text-app-body text-app-ink font-medium">{copy.quietTitle}</EmptyTitle>
                        <EmptyDescription className="text-app-label text-app-muted max-w-96">
                            {copy.quietLine({ from: date.day(filters.range.from), to: date.day(filters.range.to) })}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="mt-0">{action}</EmptyContent>
                </Empty>
            </section>
        );
    }
    if (setup && !setup.done.entry) {
        const active = setup.step === "entry";
        return (
            <section className="min-w-0">
                <h2 className="text-app-compact font-semibold">{copy.title}</h2>
                <Empty className="py-10">
                    <EmptyHeader>
                        <EmptyTitle className="text-app-body text-app-ink font-medium">
                            {setupCopy.entryTitle}
                        </EmptyTitle>
                        <EmptyDescription className="text-app-label text-app-muted max-w-96">
                            {active ? setupCopy.entryLast : setupCopy.entryLine}
                        </EmptyDescription>
                    </EmptyHeader>
                    <EmptyContent className="mt-0 flex-row flex-wrap justify-center">
                        <Button
                            className={active ? "bg-primary text-primary-foreground hover:bg-primary/90" : ""}
                            onClick={() => open({ kind: "entry" })}
                            type="button"
                            variant="outline"
                        >
                            <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                            {add.entry}
                        </Button>
                        <Link
                            className={buttonVariants({ variant: "outline" })}
                            to="/import"
                            viewTransition={viewTransition("push-left")}
                        >
                            <HugeiconsIcon icon={Upload04Icon} strokeWidth={2} />
                            {setupCopy.import}
                        </Link>
                    </EmptyContent>
                </Empty>
            </section>
        );
    }

    return (
        <section className="min-w-0">
            <Tabs
                className="gap-0"
                onValueChange={(value) => {
                    if (isTab(value)) {
                        setTab(value);
                    }
                }}
                value={tab}
            >
                <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                    <Link
                        className="text-app-compact me-auto font-semibold underline-offset-4 hover:underline"
                        search={search}
                        to="/transactions"
                        viewTransition={viewTransition("push-left")}
                    >
                        <h2>{copy.title}</h2>
                    </Link>
                    <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 @4xl:w-auto @4xl:justify-end">
                        <TabsList
                            aria-label={copy.title.value}
                            className="ring-app-edge shrink-0 rounded-full p-1 ring-1 ring-inset group-data-horizontal/tabs:h-9"
                            indicatorClassName="rounded-full"
                        >
                            {TABS.map((each) => (
                                <TabsTrigger
                                    className="text-app-label h-7 flex-none rounded-full px-2 sm:px-3"
                                    key={each}
                                    value={each}
                                >
                                    {copy[each]}
                                </TabsTrigger>
                            ))}
                        </TabsList>
                        <DropdownMenu>
                            <DropdownMenuTrigger className={SORT_TRIGGER} type="button">
                                <span>{copy.sort[sort]}</span>
                                <HugeiconsIcon icon={ArrowDown01Icon} size={14} strokeWidth={2} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-44" sideOffset={6}>
                                <MenuPrimitive.RadioGroup
                                    onValueChange={(value: string) => {
                                        const next = SORTS.find((each) => each === value);
                                        if (next) {
                                            setSort(next);
                                        }
                                    }}
                                    value={sort}
                                >
                                    {SORTS.map((each) => (
                                        <MenuPrimitive.RadioItem
                                            className={SORT_ROW}
                                            closeOnClick
                                            key={each}
                                            value={each}
                                        >
                                            {copy.sort[each]}
                                            <MenuPrimitive.RadioItemIndicator className="text-app-tint ms-auto flex items-center">
                                                <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2} />
                                            </MenuPrimitive.RadioItemIndicator>
                                        </MenuPrimitive.RadioItem>
                                    ))}
                                </MenuPrimitive.RadioGroup>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                </div>
                <TabsPanels>
                    {TABS.map((each) => (
                        <TabsContent key={each} value={each}>
                            {tab === each &&
                                (every.length === 0 ? (
                                    <Empty className="py-8">
                                        <EmptyHeader>
                                            <EmptyTitle className="text-app-body text-app-ink font-medium">
                                                {copy.empty}
                                            </EmptyTitle>
                                        </EmptyHeader>
                                        {filtered || tab !== "all" ? (
                                            <EmptyContent className="mt-0">
                                                <Button
                                                    onClick={() => {
                                                        setTab("all");
                                                        if (filtered) {
                                                            setFilters({ accounts: [], categories: [] });
                                                        }
                                                    }}
                                                    type="button"
                                                    variant="outline"
                                                >
                                                    {filtered ? empty.clearAll : copy.all}
                                                </Button>
                                            </EmptyContent>
                                        ) : null}
                                    </Empty>
                                ) : (
                                    <TransactionPage
                                        every={every}
                                        grouped={sort !== "largest"}
                                        key={JSON.stringify([
                                            filters.range.key,
                                            filters.accounts,
                                            filters.categories,
                                            tab,
                                            sort,
                                        ])}
                                        search={search}
                                        showAccount={openAccounts(ledger.books).length > 1 || Boolean(setup)}
                                    />
                                ))}
                        </TabsContent>
                    ))}
                </TabsPanels>
            </Tabs>
        </section>
    );
}

function TransactionPage({
    every,
    grouped,
    search,
    showAccount,
}: {
    every: readonly FoldedRow[];
    grouped: boolean;
    search: DashboardSearch & PageSearch;
    showAccount: boolean;
}) {
    const { ledger } = useDashboard();
    const { transactions: copy } = useIntlayer("dashboard-home");
    const { locale } = useLocale();
    const categoryName = useCategoryName();
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const installmentLabel = useInstallmentLabel();
    const [page, setPage] = useState(0);
    const catalog = catalogOf(ledger);
    const total = every.length;
    const pageCount = Math.max(1, Math.ceil(total / ROWS_SHOWN));
    const safePage = Math.min(page, pageCount - 1);
    const start = safePage * ROWS_SHOWN;
    const rows = every.slice(start, start + ROWS_SHOWN);
    const days = grouped ? dayRunsOf(ledger, rows, every) : null;
    const accountName = (id: string | null) => (id ? (ledger.accounts.get(id)?.name ?? "") : copy.noAccount);
    const count = (value: number) => value.toLocaleString(locale);
    const second = (row: FoldedRow, figure: ReturnType<typeof figureOf>) => {
        if (figure.arrived !== null && "fromId" in row) {
            const arrived = money(figure.arrived, row.arrivedCurrency);
            return (
                <span className={cn(SUB, "flex justify-end")}>
                    <span aria-hidden>→ {arrived}</span>
                    <span className="sr-only">{copy.arrived({ amount: arrived })}</span>
                </span>
            );
        }
        if (figure.fee === null) {
            return null;
        }
        const [charged, ...more] = row.fees;
        const chargedIn = charged && more.length === 0 ? catalog.transaction(charged.id)?.currency : null;
        const fee = charged && chargedIn ? money(charged.original, chargedIn) : money(figure.fee, ledger.currency);
        return (
            <span className={cn(SUB, "block")}>
                +{fee}
                <span className={fee.length > LONG_FEE ? "hidden @2xl:inline" : ""}> {copy.feeWord}</span>
            </span>
        );
    };
    const renderRow = (row: FoldedRow) => {
        const index = rows.indexOf(row);
        const figure = figureOf(ledger, row);
        const line = second(row, figure);
        if ("fromId" in row) {
            const names = `${accountName(row.fromId)} → ${accountName(row.toId)}`;
            const transferNote = catalog.transfer(row.id)?.note?.trim() ?? "";
            return (
                <div
                    className={cn(ROW, showAccount ? ROW_GRID_WITH_ACCOUNT : ROW_GRID_NO_ACCOUNT)}
                    key={row.id}
                    style={staggerStyle(index)}
                >
                    <div className="flex min-w-0 items-center gap-2 @4xl:items-start">
                        <span className="shrink-0">
                            <TransferTile from={catalog.account(row.fromId)} to={catalog.account(row.toId)} />
                        </span>
                        <div className="flex min-w-0 flex-1 flex-col">
                            <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                <span className="text-app-label text-app-ink w-auto min-w-0 font-medium wrap-anywhere">
                                    <Link
                                        className={NAME_LINK}
                                        search={{ ...search, entry: row.id }}
                                        to="/transactions"
                                        viewTransition={viewTransition("push-left")}
                                    >
                                        {names}
                                    </Link>
                                </span>
                                {transferNote ? (
                                    <span className="text-app-muted text-app-caption min-w-0 wrap-anywhere @4xl:hidden">
                                        {transferNote}
                                    </span>
                                ) : null}
                            </div>
                            {transferNote ? (
                                <span className="text-app-muted text-app-caption hidden min-w-0 wrap-anywhere @4xl:block">
                                    {transferNote}
                                </span>
                            ) : null}
                            <span className="text-app-muted text-app-caption flex min-w-0 flex-wrap items-center gap-x-1.5 @4xl:hidden">
                                <span>{copy.transfer}</span>
                            </span>
                        </div>
                    </div>
                    <div className="text-app-label hidden min-w-0 items-center gap-2 @4xl:flex">
                        <span className="truncate">{copy.transfer}</span>
                    </div>
                    {showAccount ? <span className="hidden @4xl:block" /> : null}
                    <div className="flex min-w-0 flex-col items-end gap-0.5">
                        <span className="dash-figure text-app-label text-app-ink font-medium whitespace-nowrap">
                            {money(figure.shown.amount, figure.shown.currency)}
                        </span>
                        {line}
                    </div>
                </div>
            );
        }
        const top = ledger.categories.get(row.topId);
        const name = top ? categoryName(top) : "";
        const merchant = row.note.trim() || name;
        const note = catalog.transaction(row.id)?.details?.trim() ?? "";
        const imageKey = catalog.transaction(row.id)?.imageKey;
        const standsAlone = row.feeFor !== null;
        const feeKind = catalog.transaction(row.id)?.feeForId ? copy.cardFee : copy.transferFee;
        const category = standsAlone ? feeKind : name;
        const amount = row.income ? figure.shown.amount : -figure.shown.amount;
        const amountTone = row.income ? "text-app-income" : "text-app-spend";
        const { installment } = row;
        return (
            <div
                className={cn(ROW, showAccount ? ROW_GRID_WITH_ACCOUNT : ROW_GRID_NO_ACCOUNT)}
                key={row.key}
                style={staggerStyle(index)}
            >
                <div className="flex min-w-0 items-center gap-2 @4xl:items-start">
                    <span className="shrink-0">
                        {standsAlone ? (
                            <FeeTile />
                        ) : (
                            <MerchantTile imageUrl={photoSrc(imageKey)} name={merchant} size="md" />
                        )}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-col">
                        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <span className="text-app-label text-app-ink w-auto min-w-0 font-medium wrap-anywhere">
                                {installment ? (
                                    <Link
                                        className={NAME_LINK}
                                        params={{ planId: installment.planId }}
                                        to="/installments/$planId"
                                        viewTransition={viewTransition("push-left")}
                                    >
                                        {merchant}
                                    </Link>
                                ) : (
                                    <Link
                                        className={NAME_LINK}
                                        search={{ ...search, entry: row.id }}
                                        to="/transactions"
                                        viewTransition={viewTransition("push-left")}
                                    >
                                        {merchant}
                                    </Link>
                                )}
                            </span>
                            {note ? (
                                <span className="text-app-muted text-app-caption min-w-0 wrap-anywhere @4xl:hidden">
                                    {note}
                                </span>
                            ) : null}
                        </div>
                        {note ? (
                            <span className="text-app-muted text-app-caption hidden min-w-0 wrap-anywhere @4xl:block">
                                {note}
                            </span>
                        ) : null}
                        {installment ? (
                            <span className="text-app-muted text-app-caption hidden min-w-0 wrap-anywhere @4xl:block">
                                {installmentLabel(installment)}
                            </span>
                        ) : null}
                        <span className="text-app-muted text-app-caption flex min-w-0 flex-wrap items-center gap-x-1.5 @4xl:hidden">
                            {standsAlone ? null : (
                                <span
                                    aria-hidden
                                    className="size-[7px] shrink-0 rounded-full"
                                    style={{ backgroundColor: top?.color }}
                                />
                            )}
                            <span>{category}</span>
                            {showAccount && row.accountId ? (
                                <>
                                    <span aria-hidden>·</span>
                                    <span>{accountName(row.accountId)}</span>
                                </>
                            ) : null}
                            {installment ? (
                                <>
                                    <span aria-hidden>·</span>
                                    <span>{installmentLabel(installment)}</span>
                                </>
                            ) : null}
                        </span>
                    </div>
                </div>
                <div className="text-app-label hidden min-w-0 items-center gap-2 @4xl:flex">
                    {standsAlone ? (
                        <span className="text-app-muted truncate">{feeKind}</span>
                    ) : (
                        <>
                            <span
                                aria-hidden
                                className="size-[7px] shrink-0 rounded-full"
                                style={{ backgroundColor: top?.color }}
                            />
                            <span className="truncate">{name}</span>
                        </>
                    )}
                </div>
                {showAccount ? (
                    <span className="text-app-muted text-app-label hidden min-w-0 truncate @4xl:block">
                        {row.accountId ? accountName(row.accountId) : copy.noAccount}
                    </span>
                ) : null}
                <div className="flex min-w-0 flex-col items-end gap-0.5">
                    <span className={cn("dash-figure text-app-label font-medium whitespace-nowrap", amountTone)}>
                        {money(amount, figure.shown.currency, "always")}
                    </span>
                    {line}
                </div>
            </div>
        );
    };

    return (
        <>
            <div className="mt-3 flex flex-col">
                {days === null
                    ? rows.map((row) => (
                          <div
                              className="grid grid-cols-1 items-baseline gap-y-1 @4xl:grid-cols-[4.5rem_minmax(0,1fr)] @4xl:gap-x-4"
                              key={keyOf(row)}
                          >
                              <span className="dash-figure text-app-label text-app-ink">{date.day(row.day)}</span>
                              {renderRow(row)}
                          </div>
                      ))
                    : days.map(({ day, net, rows: dayRows }, dayIndex) => (
                          <Fragment key={day}>
                              {dayIndex > 0 ? <Separator className="bg-app-rule" /> : null}
                              <div className="grid grid-cols-1 gap-y-1 py-3 @4xl:grid-cols-[4.5rem_minmax(0,1fr)] @4xl:gap-x-4">
                                  <div className="flex items-baseline justify-between gap-2 @4xl:flex-col @4xl:items-start @4xl:justify-start">
                                      <span className="dash-figure text-app-label text-app-ink font-medium">
                                          {date.day(day)}
                                      </span>
                                      <span className={cn("dash-figure text-app-caption", netTone(net))}>
                                          {money(net, ledger.currency, "always")}
                                      </span>
                                  </div>
                                  <div className="flex min-w-0 flex-col">{dayRows.map(renderRow)}</div>
                              </div>
                          </Fragment>
                      ))}
            </div>
            <div className="border-app-rule mt-1 flex flex-wrap items-center gap-x-3 gap-y-2 border-t pt-3">
                <span className="dash-figure text-app-muted text-app-caption">
                    {copy.range({
                        from: count(start + 1),
                        to: count(Math.min(start + ROWS_SHOWN, total)),
                        total: count(total),
                    })}
                </span>
                <div className="ms-auto flex items-center gap-2">
                    <Link
                        className="text-app-label text-app-ink font-medium underline-offset-4 hover:underline"
                        search={search}
                        to="/transactions"
                        viewTransition={viewTransition("push-left")}
                    >
                        {copy.seeAll}
                    </Link>
                    <Button
                        aria-label={copy.previous.value}
                        disabled={safePage === 0}
                        onClick={() => setPage(safePage - 1)}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
                    </Button>
                    <Button
                        aria-label={copy.next.value}
                        disabled={safePage >= pageCount - 1}
                        onClick={() => setPage(safePage + 1)}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowRight01Icon} size={16} strokeWidth={2} />
                    </Button>
                </div>
            </div>
        </>
    );
}
