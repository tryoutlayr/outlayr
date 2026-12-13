import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowRight02Icon from "@hugeicons/core-free-icons/ArrowRight02Icon";
import Upload04Icon from "@hugeicons/core-free-icons/Upload04Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Tabs } from "panelui-web/tabs";
import { useId, useState } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { searchPatch } from "@/components/dashboard/shell/filters";
import { FeeTile, MerchantTile, TransferTile } from "@/components/ledger/tiles";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { photoSrc } from "@/lib/photo-src";

import { CardFrame } from "./card-frame";
import { catalogOf } from "./catalog";
import { Empty } from "./empty";
import { useCategoryName, useDateFormat } from "./format";
import type { SetupState } from "./model";
import { figureOf, foldFees, viewRows } from "./rows";
import type { FoldedRow } from "./rows";

const ROWS_SHOWN = 6;
const LONG_FEE = 8;
const TABS = ["all", "expenses", "incomeTab"] as const;
type Tab = (typeof TABS)[number];
const isTab = (value: unknown): value is Tab => TABS.some((each) => each === value);
const TYPE_OF = { expenses: "expenses", incomeTab: "income" } as const;

const ROW =
    "relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 border-app-rule py-3.5 [--tile-ring:var(--color-app-group)] @[640px]:min-h-9 @[640px]:py-1 hover:bg-app-hover focus-within:bg-app-hover";
const ROW_5 = "@[640px]:grid-cols-[1.25fr_1.05fr_1fr_0.55fr_minmax(6rem,0.65fr)]";
const ROW_4 = "@[640px]:grid-cols-[1.25fr_1.05fr_0.55fr_minmax(6rem,0.65fr)]";
const HEAD = "hidden h-8 items-center gap-x-2 border-app-rule border-b text-app-caption text-app-muted @[640px]:grid";
const SUB = "dash-figure text-app-caption text-app-muted";
const AMOUNT = "dash-figure text-app-label text-app-ink font-medium wrap-anywhere";
const LINK = "block truncate outline-none after:absolute after:inset-0 focus-visible:underline";

export function Transactions({ quiet, setup }: { quiet: boolean; setup: SetupState | null }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { add } = useIntlayer("dashboard");
    const { open } = useAccountFlows();
    const { setup: setupCopy, transactions: copy } = useIntlayer("dashboard-home");
    const { locale } = useLocale();
    const categoryName = useCategoryName();
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const [tab, setTab] = useState<Tab>("all");

    const [rowsEnter, setRowsEnter] = useState(false);
    useOnMount(() => {
        setRowsEnter(true);
    });
    const tableId = useId();
    const catalog = catalogOf(ledger);
    const every = foldFees(
        viewRows(
            ledger,
            { accounts: filters.accounts, categories: filters.categories, period: filters.range },
            "newest"
        ).filter((row) => tab === "all" || ("income" in row && row.income === (tab === "incomeTab")))
    );
    const rows = every.slice(0, ROWS_SHOWN);
    // Home quarters roll with the selected month. Transactions uses calendar quarters.
    const search = {
        ...searchPatch({ accounts: filters.accounts, categories: filters.categories, period: filters.period.key }),
        from: filters.choice ? filters.range.from : undefined,
        to: filters.choice ? filters.range.to : undefined,
        type: tab === "all" ? undefined : TYPE_OF[tab],
    };
    if (quiet) {
        const current = periodOf(filters.currentKey, ledger.firstDayOfMonth);
        const month = date.month(current.key);
        return (
            <CardFrame title={copy.title}>
                <Empty
                    action={
                        filters.range.key === filters.currentKey ? null : (
                            <Button onClick={() => setFilters({ period: null, range: null })}>
                                {copy.backTo({ month: `${month.charAt(0).toLocaleUpperCase()}${month.slice(1)}` })}
                            </Button>
                        )
                    }
                    body={copy.quietLine({ from: date.day(filters.range.from), to: date.day(filters.range.to) })}
                    kind="dock"
                    title={copy.quietTitle}
                />
            </CardFrame>
        );
    }
    if (setup && !setup.done.entry) {
        const active = setup.step === "entry";
        return (
            <CardFrame className={active ? "ring-app-tint ring-1" : ""} title={copy.title}>
                <Empty
                    action={
                        <>
                            <Button onClick={() => open({ kind: "entry" })} variant={active ? "default" : "outline"}>
                                <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                                {add.entry}
                            </Button>
                            <Button
                                nativeButton={false}
                                render={<Link to="/import" viewTransition={viewTransition("push-left")} />}
                                variant="outline"
                            >
                                <HugeiconsIcon icon={Upload04Icon} strokeWidth={2} />
                                {setupCopy.import}
                            </Button>
                        </>
                    }
                    body={active ? setupCopy.entryLast : setupCopy.entryLine}
                    messageClassName="[&>div:last-child]:max-w-full [&>div:last-child]:flex-wrap"
                    kind="dock"
                    title={setupCopy.entryTitle}
                />
            </CardFrame>
        );
    }
    const showAccount = Boolean(setup) || openAccounts(ledger.books).length > 1;
    const count = (value: number) => value.toLocaleString(locale);
    const accountName = (id: string) => ledger.accounts.get(id)?.name ?? "";
    const second = (row: FoldedRow, figure: ReturnType<typeof figureOf>) => {
        if (figure.arrived !== null && "fromId" in row) {
            const arrived = money(figure.arrived, row.arrivedCurrency);
            return (
                <span className={`${SUB} flex justify-end`}>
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
            <span className={`${SUB} block`}>
                +{fee}
                <span className={fee.length > LONG_FEE ? "hidden @2xl:inline" : ""}> {copy.feeWord}</span>
            </span>
        );
    };
    return (
        <CardFrame
            action={
                <Tabs onValueChange={(value) => isTab(value) && setTab(value)} value={tab}>
                    <Tabs.List
                        aria-label={copy.title.value}
                        className="bg-app-rail rounded-app-sm [&>[data-slot=tabs-indicator]]:rounded-app-xs [&>[data-slot=tabs-indicator]]:bg-app-group gap-0 p-[3px]"
                    >
                        {TABS.map((each) => (
                            <Tabs.Trigger
                                aria-controls={tableId}
                                id={`${tableId}-${each}`}
                                className="rounded-app-xs text-app-caption h-6.5 px-2.5 font-medium"
                                key={each}
                                value={each}
                            >
                                {copy[each]}
                            </Tabs.Trigger>
                        ))}
                    </Tabs.List>
                </Tabs>
            }
            footer={
                setup || every.length === 0 ? undefined : (
                    <>
                        <span className="text-app-muted">{copy.entries}</span>
                        <span className="dash-figure text-app-ink font-medium">
                            {every.length <= ROWS_SHOWN
                                ? count(every.length)
                                : copy.shownOf({ shown: count(ROWS_SHOWN), total: count(every.length) })}
                        </span>
                        <Link
                            className="text-app-tint text-app-label ms-auto inline-flex items-center gap-1 font-medium"
                            search={search}
                            to="/transactions"
                            viewTransition={viewTransition("push-left")}
                        >
                            {copy.seeAll}
                            <HugeiconsIcon icon={ArrowRight02Icon} size={14} strokeWidth={2} />
                        </Link>
                    </>
                )
            }
            title={
                <Link
                    className="inline-flex items-center gap-1 underline-offset-4 hover:underline"
                    search={search}
                    to="/transactions"
                    viewTransition={viewTransition("push-left")}
                >
                    {copy.title}
                    <HugeiconsIcon className="text-app-tint" icon={ArrowRight02Icon} size={14} strokeWidth={2} />
                </Link>
            }
        >
            <div
                aria-labelledby={`${tableId}-${tab}`}
                data-rows-enter={rowsEnter ? "" : undefined}
                key={tab}
                id={tableId}
                role="tabpanel"
            >
                <table
                    className="block w-full text-start [&_th]:text-start [&_th]:font-normal [&_th:last-child]:text-end"
                    aria-label={copy.title.value}
                >
                    <thead className="block">
                        <tr className={`${HEAD} ${showAccount ? ROW_5 : ROW_4}`}>
                            <th className="min-w-0 truncate">{copy.columns.merchant}</th>
                            <th className="min-w-0 truncate">{copy.columns.category}</th>
                            {showAccount ? <th className="min-w-0 truncate">{copy.columns.account}</th> : null}
                            <th className="min-w-0 truncate">{copy.columns.date}</th>
                            <th className="min-w-0 truncate text-end">{copy.columns.amount}</th>
                        </tr>
                    </thead>
                    <tbody className="divide-app-rule block divide-y">
                        {rows.map((row) => {
                            const figure = figureOf(ledger, row);
                            const line = second(row, figure);
                            const day = date.day(row.day);
                            if ("fromId" in row) {
                                const names = `${accountName(row.fromId)} → ${accountName(row.toId)}`;
                                return (
                                    <tr className={`${ROW} ${showAccount ? ROW_5 : ROW_4}`} key={row.id}>
                                        <td className="flex min-w-0 items-center gap-2.5">
                                            <TransferTile
                                                from={catalog.account(row.fromId)}
                                                to={catalog.account(row.toId)}
                                            />
                                            <div className="min-w-0">
                                                <Link
                                                    className={`${LINK} text-app-label font-medium`}
                                                    search={{ ...search, entry: row.id }}
                                                    to="/transactions"
                                                    viewTransition={viewTransition("push-left")}
                                                >
                                                    {names}
                                                </Link>
                                                <span
                                                    className={`${SUB} mt-0.5 flex items-center gap-1.5 truncate @[640px]:hidden`}
                                                >
                                                    <span className="truncate">{copy.transfer}</span>
                                                    <span className="shrink-0">· {day}</span>
                                                </span>
                                            </div>
                                        </td>
                                        <td className="text-app-label hidden min-w-0 truncate @[640px]:block">
                                            {copy.transfer}
                                        </td>
                                        {showAccount ? (
                                            <td aria-label={names} className="hidden @[640px]:block" />
                                        ) : null}
                                        <td className={`${SUB} hidden whitespace-nowrap @[640px]:block`}>{day}</td>
                                        <td className="min-w-0 text-end">
                                            <div className={AMOUNT}>{money(figure.amount, ledger.currency)}</div>
                                            {line}
                                        </td>
                                    </tr>
                                );
                            }
                            const top = ledger.categories.get(row.topId);
                            const name = top ? categoryName(top) : "";
                            const merchant = row.note.trim() || name;
                            const imageKey = catalog.transaction(row.id)?.imageKey;
                            const standsAlone = row.feeFor !== null;
                            const feeKind = catalog.transaction(row.id)?.feeForId ? copy.cardFee : copy.transferFee;
                            const category = standsAlone ? feeKind : name;
                            return (
                                <tr className={`${ROW} ${showAccount ? ROW_5 : ROW_4}`} key={row.id}>
                                    <td className="flex min-w-0 items-center gap-2.5">
                                        {standsAlone ? (
                                            <FeeTile />
                                        ) : (
                                            <MerchantTile imageUrl={photoSrc(imageKey)} name={merchant} size="md" />
                                        )}
                                        <div className="min-w-0">
                                            <Link
                                                className={`${LINK} text-app-label font-medium`}
                                                search={{ ...search, entry: row.id }}
                                                to="/transactions"
                                                viewTransition={viewTransition("push-left")}
                                            >
                                                {merchant}
                                            </Link>
                                            <span
                                                className={`${SUB} mt-0.5 flex items-center gap-1.5 truncate @[640px]:hidden`}
                                            >
                                                {standsAlone ? null : (
                                                    <span
                                                        aria-hidden
                                                        className="size-[7px] shrink-0 rounded-full"
                                                        style={{ backgroundColor: top?.color }}
                                                    />
                                                )}
                                                <span className="truncate">{category}</span>
                                                <span className="shrink-0">· {day}</span>
                                            </span>
                                        </div>
                                    </td>
                                    <td className="text-app-label hidden min-w-0 items-center gap-2 @[640px]:flex">
                                        {standsAlone ? (
                                            <span className="text-app-muted">{feeKind}</span>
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
                                    </td>
                                    {showAccount ? (
                                        <td className="text-app-muted hidden truncate @[640px]:block">
                                            {row.accountId ? accountName(row.accountId) : copy.noAccount}
                                        </td>
                                    ) : null}
                                    <td className={`${SUB} hidden whitespace-nowrap @[640px]:block`}>{day}</td>
                                    <td className="min-w-0 text-end">
                                        <div className={AMOUNT}>
                                            {money(
                                                row.income ? figure.amount : -figure.amount,
                                                ledger.currency,
                                                "always"
                                            )}
                                        </div>
                                        {line}
                                    </td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {rows.length === 0 ? <p className="text-app-label text-app-muted py-8">{copy.empty}</p> : null}
            </div>
        </CardFrame>
    );
}
