import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import CalendarCheckIn01Icon from "@hugeicons/core-free-icons/CalendarCheckIn01Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import InboxUploadIcon from "@hugeicons/core-free-icons/InboxUploadIcon";
import Invoice01Icon from "@hugeicons/core-free-icons/Invoice01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SwapText } from "@/components/ui/swap-text";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { RECENT_DAYS } from "@/lib/account-view";
import { archivedAccount } from "@/lib/account-writes";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { useNumberLocale } from "@/lib/exchange-locale";
import { addDays } from "@/lib/ledger";
import { viewTransition } from "@/lib/motion";
import { reflow } from "@/lib/reflow";
import { selectionRef } from "@/lib/selection";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { useAccountFlows } from "./flows";
import { Glyph } from "./glyph";
import {
    accountRows,
    accountsWorth,
    archivedRows,
    checkTextOf,
    checkedAge,
    creditLine,
    groupRows,
    monthStart,
    rateNumber,
    ratesFor,
    sortRows,
    storedSort,
    worthSeries,
} from "./model";
import type { AccountRow, AccountSort, ArchivedRow, Rate } from "./model";
import { AccountMoney, fitFigure, useAccountsMoney } from "./money";
import { SortMenu } from "./parts";
import type { AccountsSearch, AccountsTab } from "./search";

const PHONE_BOOKS = 4;
const TAB_TRIGGER =
    "text-app-label text-muted-foreground data-selected:text-app-ink hover:text-app-ink h-11 flex-none gap-1.5 rounded-none border-0 bg-transparent px-0 font-medium shadow-none";
const TAB_COUNT = "text-muted-foreground text-app-caption font-mono font-normal tabular-nums";

type BookLayout = "plain" | "sections" | "two" | "three";

interface BookClasses {
    body: string;
    book: string;
    identity: string;
    meta: string;
    name: string;
    net: string;
    row: string;
    section: string;
    sectionHead: string;
    total: string;
    value: string;
}

const SECTION_BOOK =
    "grid grid-cols-[minmax(220px,30%)_minmax(0,1fr)] grid-rows-[min-content_1fr] items-start gap-x-8 py-4";
const SECTION_NET = "grid gap-1 border-0 pt-1.5 pb-0";
const SECTION_BODY =
    "col-start-2 row-span-2 row-start-1 flex min-w-0 flex-col justify-center self-stretch border-l pl-7";
const SECTION_IDENTITY =
    "mr-auto grid min-w-0 flex-1 grid-cols-[minmax(130px,1fr)_minmax(130px,1fr)] items-center gap-x-2.5";

const BOOK_LAYOUTS: Record<BookLayout, BookClasses> = {
    plain: {
        body: "min-w-0",
        book: "",
        identity: "mr-auto flex min-w-0 flex-1 flex-col",
        meta: "min-h-6",
        name: "",
        net: "grid gap-1 border-b pt-3 pb-4",
        row: "min-h-14",
        section: "not-first:mt-3.5",
        sectionHead: "min-h-11",
        total: "text-app-figure",
        value: "",
    },
    sections: {
        body: SECTION_BODY,
        book: SECTION_BOOK,
        identity: SECTION_IDENTITY,
        meta: "min-h-0",
        name: "text-app-body",
        net: SECTION_NET,
        row: "min-h-14",
        section: "not-first:mt-1.5",
        sectionHead: "min-h-8",
        total: "text-app-heading",
        value: "min-w-35 text-app-body",
    },
    two: {
        body: `${SECTION_BODY} @[45.5rem]:block @[45.5rem]:border-l-0 @[45.5rem]:pl-0`,
        book: `${SECTION_BOOK} @[45.5rem]:block @[45.5rem]:px-6 @[45.5rem]:py-0`,
        identity: `${SECTION_IDENTITY} @[45.5rem]:flex @[45.5rem]:flex-col @[45.5rem]:items-stretch @[45.5rem]:gap-x-0`,
        meta: "min-h-0 @[45.5rem]:min-h-6",
        name: "text-app-body @[45.5rem]:text-app-title",
        net: `${SECTION_NET} @[45.5rem]:border-b @[45.5rem]:pt-3 @[45.5rem]:pb-4`,
        row: "min-h-14 @[45.5rem]:min-h-18",
        section: "not-first:mt-1.5 @[45.5rem]:not-first:mt-3.5",
        sectionHead: "min-h-8 @[45.5rem]:min-h-11",
        total: "text-app-heading @[45.5rem]:text-app-figure",
        value: "min-w-35 text-app-body @[45.5rem]:min-w-0 @[45.5rem]:text-app-label",
    },
    three: {
        body: `${SECTION_BODY} @[64rem]:block @[64rem]:border-l-0 @[64rem]:pl-0`,
        book: `${SECTION_BOOK} @[64rem]:block @[64rem]:px-6 @[64rem]:py-0`,
        identity: `${SECTION_IDENTITY} @[64rem]:flex @[64rem]:flex-col @[64rem]:items-stretch @[64rem]:gap-x-0`,
        meta: "min-h-0 @[64rem]:min-h-6",
        name: "text-app-body @[64rem]:text-app-title",
        net: `${SECTION_NET} @[64rem]:border-b @[64rem]:pt-3 @[64rem]:pb-4`,
        row: "min-h-14 @[64rem]:min-h-18",
        section: "not-first:mt-1.5 @[64rem]:not-first:mt-3.5",
        sectionHead: "min-h-8 @[64rem]:min-h-11",
        total: "text-app-heading @[64rem]:text-app-figure",
        value: "min-w-35 text-app-body @[64rem]:min-w-0 @[64rem]:text-app-label",
    },
};

interface CurrencyBook {
    assets: AccountRow[];
    cards: AccountRow[];
    code: string;
    exact: boolean;
    isMain: boolean;
    priced: boolean;
    rate: Rate | null;
    total: number;
    value: number;
}

function MonoCount({ locale, text, value }: { locale: string; text: string; value: number }) {
    const formatted = value.toLocaleString(locale);
    const pieces = text.split(formatted);
    return (
        <>
            {pieces.map((piece, index) => (
                <span key={index}>
                    {piece}
                    {index < pieces.length - 1 ? <span className="font-mono">{formatted}</span> : null}
                </span>
            ))}
        </>
    );
}

function needsCheck(row: AccountRow, ledger: ReturnType<typeof useDashboard>["ledger"]) {
    const age = checkedAge(row.checkedAt, ledger);
    return age.state === "stale" || age.state === "never";
}

function bookSum(rows: readonly AccountRow[], currency: string) {
    return (
        roundMoney(
            rows.reduce((sum, row) => sum + row.balance, 0),
            decimalsFor(currency)
        ) || 0
    );
}

function buildBooks(
    ledger: ReturnType<typeof useDashboard>["ledger"],
    assets: readonly AccountRow[],
    cards: readonly AccountRow[],
    sort: AccountSort
): CurrencyBook[] {
    const grouped = new Map<string, { assets: AccountRow[]; cards: AccountRow[] }>();
    for (const row of sortRows(assets, sort)) {
        const group = grouped.get(row.currency) ?? { assets: [], cards: [] };
        group.assets.push(row);
        grouped.set(row.currency, group);
    }
    for (const row of sortRows(cards, sort)) {
        const group = grouped.get(row.currency) ?? { assets: [], cards: [] };
        group.cards.push(row);
        grouped.set(row.currency, group);
    }
    return [...grouped]
        .map(([code, group]): CurrencyBook => {
            const isMain = code === ledger.currency;
            const rate = isMain ? null : (ratesFor(ledger, [code])[0] ?? null);
            const priced = isMain || (rate !== null && rate.rate > 0);
            const rows = [...group.assets, ...group.cards];
            return {
                assets: group.assets,
                cards: group.cards,
                code,
                exact: isMain || (rate?.exact ?? false),
                isMain,
                priced,
                rate,
                total: bookSum(rows, code),
                value: priced
                    ? roundMoney(
                          rows.reduce((sum, row) => sum + row.value, 0),
                          decimalsFor(ledger.currency)
                      ) || 0
                    : 0,
            };
        })
        .toSorted((a, b) => {
            if (a.isMain !== b.isMain) {
                return a.isMain ? -1 : 1;
            }
            if (a.priced !== b.priced) {
                return a.priced ? -1 : 1;
            }
            if (a.priced && b.priced && b.value !== a.value) {
                return b.value - a.value;
            }
            return a.code.localeCompare(b.code);
        });
}

function BandFigure({
    detail,
    label,
    size,
    tone = "",
    value,
}: {
    detail?: ReactNode;
    label: ReactNode;
    size: string;
    tone?: string;
    value: ReactNode;
}) {
    return (
        <div className="grid min-w-0 content-start gap-1.5">
            <span className="text-app-label font-medium">{label}</span>
            <strong
                className={cn(
                    "block max-w-full min-w-0 overflow-x-clip font-mono font-[550] whitespace-nowrap tabular-nums",
                    size,
                    tone
                )}
            >
                {value}
            </strong>
            {detail ? (
                <span className="text-muted-foreground text-app-caption flex min-h-4 flex-wrap items-center gap-1">
                    {detail}
                </span>
            ) : null}
        </div>
    );
}

function Kpis({
    assetValue,
    assetsTotal,
    cards,
    cardsValue,
    checked,
    excludeAssetCodes,
    excludeAssets,
    excludeCodes,
    net,
    netDelta,
    noOpen,
    phone,
    toCheck,
}: {
    assetValue: number;
    assetsTotal: number;
    cards: readonly AccountRow[];
    cardsValue: number;
    checked: number;
    excludeAssetCodes: readonly string[];
    excludeAssets: number;
    excludeCodes: readonly string[];
    net: number;
    netDelta: number;
    noOpen: boolean;
    phone: boolean;
    toCheck: number;
}) {
    const { ledger } = useDashboard();
    const format = useAccountsMoney();
    const fit = fitFigure(
        [net, assetValue, cardsValue].map((value) => format(value, ledger.currency)),
        phone ? "heading" : "figure"
    );
    const figureSize = fit.className;
    const { card, kpi, list } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const locale = useNumberLocale();
    const total = assetsTotal + cards.length;
    const cardCredit = creditLine(ledger, cards);
    let deltaTone = "text-app-muted";
    if (netDelta > 0) {
        deltaTone = "text-app-income";
    } else if (netDelta < 0) {
        deltaTone = "text-app-spend";
    }
    let netDetail: ReactNode;
    if (noOpen) {
        netDetail = <span className="font-mono">{ledger.currency}</span>;
    } else if (excludeCodes.length > 0) {
        netDetail = <span className="text-app-warn">{copy.excludesNoRate({ codes: excludeCodes.join(", ") })}</span>;
    } else {
        netDetail = (
            <>
                {copy.netChange({
                    amount: (
                        <span className={`font-mono ${deltaTone}`}>
                            <AccountMoney amount={netDelta} currency={ledger.currency} sign="always" />
                        </span>
                    ),
                })}
                <Glyph icon={ArrowRight01Icon} size={13} />
            </>
        );
    }
    let accountsDetail: ReactNode;
    if (assetsTotal === 0) {
        accountsDetail = copy.noOpenAccounts;
    } else if (excludeAssets > 0) {
        accountsDetail = copy.inAccountsExcludes({
            shown: <span className="font-mono">{(assetsTotal - excludeAssets).toLocaleString(locale)}</span>,
            total: <span className="font-mono">{assetsTotal.toLocaleString(locale)}</span>,
            codes: excludeAssetCodes.join(", "),
        });
    } else {
        accountsDetail = (
            <MonoCount locale={locale} text={list.accountCount({ count: assetsTotal }).value} value={assetsTotal} />
        );
    }
    let cardsDetail: ReactNode = null;
    if (cards.length === 0) {
        cardsDetail = kpi.noCards;
    } else if (cardCredit !== null) {
        cardsDetail = card.available({
            amount: (
                <span className="font-mono">
                    <AccountMoney amount={cardCredit.available} currency={ledger.currency} />
                </span>
            ),
        });
    }
    let checksDetail: ReactNode;
    if (total === 0) {
        checksDetail = copy.nothingToCheck;
    } else if (toCheck === 0) {
        checksDetail = copy.allUpToDate;
    } else {
        checksDetail = (
            <span className="text-app-warn">
                {copy.toCheck({ count: <span className="font-mono">{toCheck}</span> })}
            </span>
        );
    }
    const netFigure = (
        <Link
            className="rounded-app-xs grid min-w-0 content-start gap-1.5"
            to="/accounts/net-worth"
            viewTransition={viewTransition("push-left")}
        >
            <span className="text-app-label font-medium">{kpi.netWorth}</span>
            <strong
                className={cn(
                    "text-app-worth block min-w-0 overflow-x-clip font-mono font-[550] whitespace-nowrap tabular-nums",
                    figureSize
                )}
            >
                <AccountMoney amount={net} currency={ledger.currency} />
            </strong>
            <span className="text-muted-foreground text-app-caption flex min-h-4 flex-wrap items-center gap-1">
                {netDetail}
            </span>
        </Link>
    );
    if (phone) {
        return (
            <div className="@container grid grid-cols-2 gap-4 border-b py-4 [--fit-cols:2]" style={fit.style}>
                {netFigure}
                <BandFigure
                    detail={checksDetail}
                    label={copy.balanceChecks}
                    size={figureSize}
                    value={copy.checksValue({ checked, total })}
                />
            </div>
        );
    }
    return (
        <div
            className="[&>*+*]:border-app-rule [&>*+*]:pl-app-gutter @container grid grid-cols-4 border-b py-5.5 [--fit-cols:4] [&>*+*]:border-l"
            style={fit.style}
        >
            {netFigure}
            <BandFigure
                detail={accountsDetail}
                label={kpi.inAccounts}
                size={figureSize}
                value={<AccountMoney amount={assetValue} currency={ledger.currency} />}
            />
            <BandFigure
                detail={cardsDetail}
                label={list.cards}
                size={figureSize}
                tone={cards.length > 0 ? "text-app-spend" : ""}
                value={<AccountMoney amount={cardsValue} currency={ledger.currency} />}
            />
            <BandFigure
                detail={checksDetail}
                label={copy.balanceChecks}
                size={figureSize}
                value={copy.checksValue({ checked, total })}
            />
        </div>
    );
}

function Freshness({ phone = false, row }: { phone?: boolean; row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { open } = useAccountFlows();
    const date = useDateFormat();
    const { check, never, text } = checkTextOf(row.checkedAt, ledger, date, copy);
    return (
        <SwapText
            className="[&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5"
            swapKey={`${check ? "stale" : "fresh"}-${text}`}
        >
            <span
                className={cn(
                    "text-muted-foreground text-app-caption inline-flex items-center gap-1.5 font-mono whitespace-nowrap [&_svg]:shrink-0",
                    check && "text-app-warn",
                    never && "font-sans"
                )}
            >
                <Glyph icon={check ? Clock01Icon : Tick02Icon} size={14} />
                <span>{text}</span>
            </span>
            {check ? (
                <button
                    className={cn(
                        "text-app-tint text-app-label h-app-control-sm rounded-app-xs hover:bg-app-hover relative z-10 -my-1 inline-flex flex-none cursor-pointer items-center border-0 bg-transparent px-1.5 py-0 font-[550]",
                        // The 44px target reaches past the button, so its hover never tints the name above.
                        phone && "after:absolute after:inset-x-0 after:-inset-y-2"
                    )}
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        open({ accountId: row.id, kind: "check" });
                    }}
                    type="button"
                >
                    {detail.check}
                </button>
            ) : null}
        </SwapText>
    );
}

function AccountRowView({
    book,
    layout,
    phone = false,
    row,
}: {
    book: CurrencyBook;
    layout: BookLayout;
    phone?: boolean;
    row: AccountRow;
}) {
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-accounts").books;
    const card = row.kind === "liability";
    const classes = BOOK_LAYOUTS[layout];
    let converted: ReactNode = null;
    if (!book.isMain) {
        converted = book.priced ? (
            <AccountMoney align="end" amount={row.value} currency={ledger.currency} />
        ) : (
            <span>{copy.noRate}</span>
        );
    }
    const amount = (
        <>
            <span className={cn(card && "text-app-spend")}>
                <AccountMoney align="end" amount={row.balance} currency={row.currency} />
            </span>
            {converted === null ? null : (
                <small className="text-muted-foreground text-app-caption block font-normal tracking-normal">
                    {converted}
                </small>
            )}
        </>
    );
    if (layout === "plain" && !phone) {
        return (
            <div
                className={cn(
                    "before:rounded-app-sm hover:before:bg-app-hover has-[a:focus-visible]:rounded-app-sm has-[a:focus-visible]:outline-app-focus relative isolate grid min-h-14 grid-cols-[minmax(0,1fr)_minmax(0,9rem)_minmax(10rem,auto)] items-center gap-x-6 border-b before:absolute before:-inset-x-[9px] before:inset-y-0 before:-z-1 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2",
                    classes.row
                )}
                data-flow={row.id}
            >
                <div className="flex min-w-0 items-center gap-2.5">
                    <span className="grid w-6.5 flex-none place-items-center">
                        <AccountTile account={row.look} size="lg" />
                    </span>
                    <Link
                        className="text-app-ink text-app-body after:rounded-app-sm block min-w-0 cursor-pointer truncate font-[550] tracking-tight outline-none after:absolute after:inset-0 after:content-['']"
                        params={{ accountId: row.id }}
                        title={row.name}
                        to="/accounts/$accountId"
                        viewTransition={viewTransition("push-left")}
                    >
                        {row.name}
                    </Link>
                </div>
                <div className="text-muted-foreground text-app-caption flex min-w-0 items-center gap-1.5">
                    <Freshness row={row} />
                </div>
                <div
                    className={cn(
                        "text-app-label text-app-ink max-w-full min-w-0 justify-self-end overflow-x-auto overflow-y-hidden text-right font-mono font-medium tracking-tight whitespace-nowrap tabular-nums",
                        classes.value
                    )}
                >
                    {amount}
                </div>
            </div>
        );
    }
    return (
        <div
            className={cn(
                "before:rounded-app-sm hover:before:bg-app-hover has-[a:focus-visible]:rounded-app-sm has-[a:focus-visible]:outline-app-focus relative isolate flex items-center gap-2.5 border-b before:absolute before:-inset-x-[9px] before:inset-y-0 before:-z-1 has-[a:focus-visible]:outline-2 has-[a:focus-visible]:-outline-offset-2",
                classes.row,
                phone && "min-h-16"
            )}
            data-flow={row.id}
        >
            <span className="grid w-6.5 flex-none place-items-center">
                <AccountTile account={row.look} size="lg" />
            </span>
            <div className={classes.identity}>
                <Link
                    className="text-app-ink text-app-body after:rounded-app-sm block min-w-0 cursor-pointer truncate font-[550] tracking-tight outline-none after:absolute after:inset-0 after:content-['']"
                    params={{ accountId: row.id }}
                    title={row.name}
                    to="/accounts/$accountId"
                    viewTransition={viewTransition("push-left")}
                >
                    {/* Over the Check target, which reaches up to the name. */}
                    <span className="relative z-20">{row.name}</span>
                </Link>
                <div
                    className={cn(
                        "text-muted-foreground text-app-caption flex items-center gap-1.5",
                        classes.meta,
                        phone && "min-h-6"
                    )}
                >
                    <Freshness phone={phone} row={row} />
                </div>
            </div>
            <div
                className={cn(
                    "text-app-label text-app-ink max-w-3/5 flex-none overflow-x-auto overflow-y-hidden text-right font-mono font-medium tracking-tight whitespace-nowrap tabular-nums",
                    classes.value
                )}
            >
                {amount}
            </div>
        </div>
    );
}

function BookView({
    book,
    layout = "plain",
    name,
    phone = false,
    single = false,
}: {
    book: CurrencyBook;
    layout?: BookLayout;
    name: string;
    phone?: boolean;
    single?: boolean;
}) {
    const { ledger } = useDashboard();
    const { detail, kpi, list } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { locale } = useLocale();
    const assetSum = bookSum(book.assets, book.code);
    const cardSum = bookSum(book.cards, book.code);
    const classes = BOOK_LAYOUTS[layout];
    let rateText: string;
    if (book.isMain) {
        rateText = detail.mainCurrency.value;
    } else if (book.rate && book.priced) {
        rateText = copy.rateLine({
            amount: rateNumber(book.rate.rate, locale),
            from: book.rate.from,
            to: book.rate.to,
        }).value;
    } else {
        rateText = copy.noRateBook({ currency: ledger.currency }).value;
    }
    const missing = !book.isMain && !book.priced;
    // The page's own figures are in the main currency, so only a lone main book repeats them.
    const inFigures = single && book.isMain;
    return (
        <article className={cn("app-rise-in min-w-0", classes.book, phone && "mb-6")} data-flow={`book:${book.code}`}>
            {single ? null : (
                <header className="text-app-title col-start-1 row-start-1 flex min-w-0 items-center justify-between gap-3 font-semibold tracking-tight">
                    <span className={cn("min-w-0 truncate", classes.name)} title={name}>
                        {name}
                    </span>
                    <span className="text-muted-foreground text-app-label font-mono leading-none font-normal">
                        {book.code}
                    </span>
                </header>
            )}
            {single ? null : (
                <div className={cn(classes.net, phone && "pt-1.5 pb-2.5")}>
                    <div className="text-muted-foreground text-app-label flex flex-wrap items-baseline justify-between gap-x-2.5 gap-y-1 font-mono font-normal">
                        <strong
                            className={cn(
                                "block max-w-full min-w-0 overflow-x-clip font-mono font-[550] whitespace-nowrap tabular-nums",
                                classes.total,
                                book.total < 0 ? "text-app-spend" : "text-app-ink",
                                phone && "text-app-heading"
                            )}
                        >
                            <AccountMoney amount={book.total} currency={book.code} />
                        </strong>
                        {!book.isMain && book.priced ? (
                            <span className="max-w-full min-w-0 overflow-x-auto overflow-y-hidden font-mono whitespace-nowrap tabular-nums">
                                <AccountMoney align="end" amount={book.value} currency={ledger.currency} />
                            </span>
                        ) : null}
                    </div>
                    <div
                        className={cn(
                            "text-muted-foreground text-app-caption font-mono font-normal",
                            missing && "text-app-warn"
                        )}
                    >
                        {rateText}
                    </div>
                </div>
            )}
            <div className={classes.body}>
                {book.cards.length > 0 ? (
                    <>
                        {book.assets.length > 0 ? (
                            <section className={classes.section} data-flow={`assets:${book.code}`}>
                                <div
                                    className={cn(
                                        "text-app-label flex items-center justify-between gap-2.5 border-b font-[550]",
                                        classes.sectionHead
                                    )}
                                >
                                    <span>{kpi.inAccounts}</span>
                                    {inFigures ? null : (
                                        <span className="font-mono font-medium tabular-nums">
                                            <AccountMoney align="end" amount={assetSum} currency={book.code} />
                                        </span>
                                    )}
                                </div>
                                <div>
                                    {book.assets.map((row) => (
                                        <AccountRowView
                                            book={book}
                                            key={row.id}
                                            layout={layout}
                                            phone={phone}
                                            row={row}
                                        />
                                    ))}
                                </div>
                            </section>
                        ) : null}
                        <section className={classes.section} data-flow={`cards:${book.code}`}>
                            <div
                                className={cn(
                                    "text-app-label flex items-center justify-between gap-2.5 border-b font-[550]",
                                    classes.sectionHead
                                )}
                            >
                                <span>{list.cards}</span>
                                {inFigures ? null : (
                                    <span className="text-app-spend font-mono font-medium tabular-nums">
                                        <AccountMoney align="end" amount={cardSum} currency={book.code} />
                                    </span>
                                )}
                            </div>
                            <div>
                                {book.cards.map((row) => (
                                    <AccountRowView book={book} key={row.id} layout={layout} phone={phone} row={row} />
                                ))}
                            </div>
                        </section>
                    </>
                ) : (
                    <div>
                        {book.assets.map((row) => (
                            <AccountRowView book={book} key={row.id} layout={layout} phone={phone} row={row} />
                        ))}
                    </div>
                )}
            </div>
        </article>
    );
}

function BooksView({ books, names }: { books: readonly CurrencyBook[]; names: ReadonlyMap<string, string> }) {
    const count = books.length;
    const single = count === 1;
    let layout: BookLayout = "sections";
    if (single) {
        layout = "plain";
    } else if (count === 2) {
        layout = "two";
    } else if (count === 3) {
        layout = "three";
    }
    return (
        <div
            className={cn(
                "min-w-0",
                layout === "sections" && "divide-app-rule divide-y",
                layout === "two" &&
                    "divide-app-rule divide-y @[45.5rem]:-mx-6 @[45.5rem]:grid @[45.5rem]:grid-cols-2 @[45.5rem]:divide-x @[45.5rem]:divide-y-0",
                layout === "three" &&
                    "divide-app-rule divide-y @[64rem]:-mx-6 @[64rem]:grid @[64rem]:grid-cols-3 @[64rem]:divide-x @[64rem]:divide-y-0"
            )}
            data-count={count}
        >
            {books.map((book) => (
                <BookView
                    book={book}
                    key={book.code}
                    layout={layout}
                    name={names.get(book.code) ?? book.code}
                    single={single}
                />
            ))}
        </div>
    );
}

function ArchivedMenu({ onRestore, row }: { onRestore: (row: ArchivedRow) => void; row: ArchivedRow }) {
    const { actions, flows } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={actions.more({ name: row.name }).value}
                        className="text-muted-foreground"
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48" sideOffset={4}>
                <DropdownMenuItem onClick={() => onRestore(row)}>
                    <Glyph icon={InboxUploadIcon} size={16} />
                    {flows.restore}
                </DropdownMenuItem>
                <DropdownMenuItem render={<Link search={{ accounts: row.id, span: "all" }} to="/transactions" />}>
                    <Glyph icon={Invoice01Icon} size={16} />
                    {flows.seeTransactions}
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" onClick={() => open({ accountId: row.id, kind: "delete" })}>
                    <Glyph icon={Delete02Icon} size={16} />
                    {actions.delete}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function ArchivedList({ phone, rows }: { phone: boolean; rows: readonly ArchivedRow[] }) {
    const { ledger } = useDashboard();
    const { flows } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const committer = useLedgerCommitter();
    const date = useDateFormat();
    const restore = (row: ArchivedRow) => {
        const account = ledger.books.accounts.find((each) => each.localId === row.id);
        if (account) {
            void committer.commit([archivedAccount(account, null, Date.now())], {
                failed: flows.restoreFailed({ name: row.name }).value,
            });
        }
    };
    return (
        <section className="app-rise-in min-w-0">
            <div className="flex min-h-11 items-center justify-between gap-3 border-b">
                <h2 className="text-app-title font-[550] tracking-tight">{copy.excludedFromNetWorth}</h2>
                <span className="text-muted-foreground text-app-label font-mono font-normal">{ledger.currency}</span>
            </div>
            {rows.length === 0 ? (
                <p className="text-muted-foreground text-app-label py-6" data-flow="none">
                    {copy.noArchived}
                </p>
            ) : (
                rows.map((row) => (
                    <div
                        className="hover:bg-app-hover flex min-h-18 items-center gap-6 border-b max-sm:min-h-16 max-sm:gap-3"
                        data-flow={row.id}
                        key={row.id}
                    >
                        <Link
                            className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch"
                            search={{ accounts: row.id, span: "all" }}
                            to="/transactions"
                        >
                            <span className="shrink-0 opacity-60">
                                <AccountTile account={row.look} size="lg" />
                            </span>
                            <div className="min-w-0">
                                <span
                                    className="text-muted-foreground text-app-body block truncate font-[550]"
                                    title={row.name}
                                >
                                    {row.name}
                                </span>
                                <span className="text-muted-foreground text-app-caption block">
                                    {copy.archivedOn({
                                        date: <span className="font-mono">{date.day(row.archivedDay)}</span>,
                                    })}
                                </span>
                            </div>
                            <span className="text-muted-foreground text-app-label ms-auto shrink-0 font-mono font-medium whitespace-nowrap tabular-nums">
                                <AccountMoney align="end" amount={row.balance} currency={row.currency} />
                            </span>
                            <span className="sr-only">{flows.seeTransactions}</span>
                            <Glyph className="text-app-muted shrink-0" icon={ArrowRight01Icon} size={16} />
                        </Link>
                        {phone ? null : (
                            <Button onClick={() => restore(row)} size="sm" variant="outline">
                                {flows.restore}
                            </Button>
                        )}
                        <ArchivedMenu onRestore={restore} row={row} />
                    </div>
                ))
            )}
        </section>
    );
}

function PhoneBooks({
    books,
    names,
    pendingOf,
}: {
    books: readonly CurrencyBook[];
    names: ReadonlyMap<string, string>;
    pendingOf: (book: CurrencyBook) => number;
}) {
    const { ledger } = useDashboard();
    const { list } = useIntlayer("dashboard-accounts");
    const [picked, setPicked] = useState(ledger.currency);
    const selected = books.find((book) => book.code === picked) ?? books[0];
    const [shownCode, setShownCode] = useState(selected?.code ?? null);
    const [swapped, setSwapped] = useState(false);
    if (!selected) {
        return null;
    }
    if (selected.code !== shownCode) {
        setShownCode(selected.code);
        setSwapped(true);
    }
    const first = books.slice(0, PHONE_BOOKS);
    const visible = first.some((book) => book.code === selected.code)
        ? first
        : [...books.slice(0, PHONE_BOOKS - 1), selected];
    const rest = books.filter((book) => !visible.some((each) => each.code === book.code));
    const tab = (book: CurrencyBook) => {
        const count = pendingOf(book);
        return (
            <button
                aria-selected={book.code === selected.code}
                className="text-muted-foreground text-app-label aria-selected:text-app-ink rounded-app-xs aria-selected:after:bg-app-tint relative inline-flex h-11 min-w-0 flex-1 basis-0 cursor-pointer items-center justify-center gap-1.5 border-0 bg-transparent px-1 font-mono whitespace-nowrap group-data-measured/books:after:hidden aria-selected:after:absolute aria-selected:after:inset-x-0 aria-selected:after:bottom-0 aria-selected:after:h-0.5 aria-selected:after:content-['']"
                key={book.code}
                onClick={() => setPicked(book.code)}
                onKeyDown={(event) => {
                    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") {
                        return;
                    }
                    event.preventDefault();
                    const step = event.key === "ArrowRight" ? 1 : -1;
                    const at = visible.findIndex((each) => each.code === book.code);
                    const next = visible[(at + step + visible.length) % visible.length];
                    if (!next) {
                        return;
                    }
                    setPicked(next.code);
                    const tabs = event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [];
                    tabs[visible.indexOf(next)]?.focus();
                }}
                role="tab"
                type="button"
            >
                {book.code}
                {count > 0 ? (
                    <span className="text-app-warn text-app-caption font-mono tabular-nums">{count}</span>
                ) : null}
            </button>
        );
    };
    return (
        <>
            <div
                aria-label={list.byCurrency.value}
                className="group/books relative -mt-3 mb-4.5 flex min-h-11 items-center gap-2 border-b"
                ref={selectionRef}
                role="tablist"
            >
                {visible.map(tab)}
                <span
                    aria-hidden="true"
                    className="bg-app-tint pointer-events-none absolute top-0 left-0 h-0.5"
                    data-underline=""
                />
                {rest.length > 0 ? (
                    <DropdownMenu>
                        <DropdownMenuTrigger
                            render={
                                <Button className="min-w-0 flex-1 basis-0 font-mono" size="sm" variant="ghost">
                                    <span>+{rest.length}</span>
                                    <Glyph icon={ArrowDown01Icon} size={14} />
                                </Button>
                            }
                        />
                        <DropdownMenuContent align="end" className="w-48" sideOffset={4}>
                            {rest.map((book) => {
                                const count = pendingOf(book);
                                return (
                                    <DropdownMenuItem key={book.code} onClick={() => setPicked(book.code)}>
                                        <span className="font-mono">{book.code}</span>
                                        <span className="text-muted-foreground min-w-0 truncate">
                                            {names.get(book.code) ?? book.code}
                                        </span>
                                        {count > 0 ? (
                                            <span className="text-app-warn text-app-caption ms-auto font-mono tabular-nums">
                                                {count}
                                            </span>
                                        ) : null}
                                    </DropdownMenuItem>
                                );
                            })}
                        </DropdownMenuContent>
                    </DropdownMenu>
                ) : null}
            </div>
            <div data-motion={swapped ? "dissolve" : undefined} key={selected.code}>
                <BookView book={selected} name={names.get(selected.code) ?? selected.code} phone />
            </div>
        </>
    );
}

function AddAccountMenu({ phone }: { phone: boolean }) {
    const { actions, columns, flows } = useIntlayer("dashboard-accounts");
    const { open } = useAccountFlows();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button size={phone ? "sm" : "default"} />}>
                <Glyph icon={Add01Icon} size={16} />
                {actions.addAccount}
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56" sideOffset={4}>
                <DropdownMenuItem onClick={() => open({ kind: "create", type: "bank" })}>
                    <Glyph icon={BankIcon} size={16} />
                    {columns.account}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => open({ kind: "create", type: "card" })}>
                    <Glyph icon={CreditCardIcon} size={16} />
                    {flows.cardOrLoan}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => open({ kind: "purchase" })}>
                    <Glyph icon={CalendarCheckIn01Icon} size={16} />
                    {flows.purchaseInInstallments}
                </DropdownMenuItem>
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function PageMenu({ phone }: { phone: boolean }) {
    const { actions, flows, kpi } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { open } = useAccountFlows();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<Button aria-label={copy.moreActions.value} size="icon" variant="ghost" />}>
                <Glyph icon={MoreHorizontalIcon} size={19} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                <DropdownMenuItem
                    render={<Link to="/accounts/net-worth" viewTransition={viewTransition("push-left")} />}
                >
                    {kpi.netWorth}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => open({ kind: "purchase" })}>
                    {flows.purchaseInInstallments}
                </DropdownMenuItem>
                {phone ? (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => open({ kind: "transfer" })}>
                            {actions.transfer}
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            render={<Link to="/accounts/reorder" viewTransition={viewTransition("push-left")} />}
                        >
                            {actions.reorder}
                        </DropdownMenuItem>
                    </>
                ) : null}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function TabsRow({
    archivedCount,
    booksCount,
    onSearch,
    onSort,
    openCount,
    sort,
    tab,
}: {
    archivedCount: number;
    booksCount: number;
    onSearch: (next: AccountsSearch) => void;
    onSort: (sort: AccountSort) => void;
    openCount: number;
    sort: AccountSort;
    tab: AccountsTab;
}) {
    const { list } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    return (
        <div className="mb-5.5 flex min-h-11 items-center justify-between gap-3 border-b" data-flow="tabs">
            <Tabs
                className="gap-0"
                onValueChange={(value) => {
                    if (value === "open" || value === "archived") {
                        onSearch({ tab: value === "open" ? undefined : "archived" });
                    }
                }}
                value={tab}
            >
                <TabsList
                    aria-label={list.title.value}
                    className="gap-5 bg-transparent p-0 group-data-horizontal/tabs:h-11"
                    indicatorClassName="bg-app-tint"
                    variant="line"
                >
                    <TabsTrigger className={TAB_TRIGGER} value="open">
                        {copy.openTab}
                        <span className={TAB_COUNT}>{openCount}</span>
                    </TabsTrigger>
                    <TabsTrigger className={TAB_TRIGGER} value="archived">
                        {copy.archivedTab}
                        <span className={TAB_COUNT}>{archivedCount}</span>
                    </TabsTrigger>
                </TabsList>
            </Tabs>
            <SortMenu hidden={tab !== "open" || booksCount === 0} onSort={onSort} sort={sort} />
        </div>
    );
}

export function EmptyAccounts() {
    const { empty } = useIntlayer("dashboard-accounts");
    const phone = useViewport({ below: 40 });
    return (
        <div className="flex min-w-0 flex-1 flex-col items-center gap-3 px-4 pt-32 pb-16 text-center" data-flow="empty">
            <h2 className="text-app-title font-semibold">{empty.title}</h2>
            <p className="text-muted-foreground text-app-body">{empty.line}</p>
            <div className="mt-2">
                <AddAccountMenu phone={phone} />
            </div>
        </div>
    );
}

export function AccountsScreen({
    onSearch,
    tab,
}: {
    onSearch: (next: AccountsSearch, options?: { replace?: boolean }) => void;
    tab: AccountsTab;
}) {
    const { ledger, overview, accountWorth } = useDashboard();
    const { actions, list } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { open, sort: saveSort } = useAccountFlows();
    const phone = useViewport({ below: 40 });
    const { locale } = useLocale();
    const [shownTab, setShownTab] = useState(tab);
    const [swapped, setSwapped] = useState(false);
    if (tab !== shownTab) {
        setShownTab(tab);
        setSwapped(true);
    }
    const sort = storedSort(ledger);
    const rows = accountRows(ledger, overview);
    const { assets, cards } = groupRows(rows);
    const books = buildBooks(ledger, assets, cards, sort);
    const names = new Map(
        currencyOptionsFor(
            books.map((book) => book.code),
            locale
        ).map((option) => [option.value, option.label])
    );
    const archived = archivedRows(ledger);
    const listed = [...assets, ...cards];
    const toCheck = listed.filter((row) => needsCheck(row, ledger)).length;
    const checked = listed.length - toCheck;
    const empty = listed.length === 0 && archived.length === 0;
    const noOpen = listed.length === 0;
    const unpriced = books.filter((book) => !book.isMain && !book.priced);
    const unpricedAssetBooks = unpriced.filter((book) => book.assets.length > 0);
    const pricedAssets = assets.filter((row) => books.find((book) => book.code === row.currency)?.priced ?? true);
    const assetValue =
        roundMoney(
            assets.reduce((sum, row) => sum + row.value, 0),
            decimalsFor(ledger.currency)
        ) || 0;
    const cardsValue =
        roundMoney(
            cards.reduce((sum, row) => sum + row.value, 0),
            decimalsFor(ledger.currency)
        ) || 0;
    const { now } = accountWorth ?? accountsWorth(ledger, RECENT_DAYS);
    const net = now?.net ?? 0;
    const [monthBefore] = worthSeries(ledger, [addDays(monthStart(ledger.today), -1)]);
    const netDelta = net - (monthBefore?.net ?? 0);
    const pendingOf = (book: CurrencyBook) =>
        [...book.assets, ...book.cards].filter((row) => needsCheck(row, ledger)).length;
    const importButton = (
        <Button
            render={<Link to="/import" viewTransition={viewTransition("push-left")} />}
            variant={empty ? "outline" : "ghost"}
        >
            {actions.import}
        </Button>
    );
    let pageActions: ReactNode;
    if (empty) {
        pageActions = importButton;
    } else if (noOpen) {
        pageActions = (
            <>
                {importButton}
                <AddAccountMenu phone={phone} />
            </>
        );
    } else if (phone) {
        pageActions = (
            <>
                <PageMenu phone />
                <AddAccountMenu phone />
            </>
        );
    } else {
        pageActions = (
            <>
                <Button onClick={() => open({ kind: "transfer" })} variant="ghost">
                    {actions.transfer}
                </Button>
                <Button
                    render={<Link to="/accounts/reorder" viewTransition={viewTransition("push-left")} />}
                    variant="ghost"
                >
                    {actions.reorder}
                </Button>
                <PageMenu phone={false} />
                <AddAccountMenu phone={false} />
            </>
        );
    }
    const booksOrArchive = () => {
        if (tab === "archived") {
            return <ArchivedList phone={phone} rows={archived} />;
        }
        if (noOpen) {
            return (
                <div className="flex flex-wrap items-center gap-3 py-6">
                    <p className="text-muted-foreground text-app-label">{copy.noOpenAccounts}</p>
                    <Button onClick={() => onSearch({ tab: "archived" })} size="sm" type="button" variant="outline">
                        {copy.viewArchived}
                    </Button>
                </div>
            );
        }
        if (phone) {
            return <PhoneBooks books={books} names={names} pendingOf={pendingOf} />;
        }
        return <BooksView books={books} names={names} />;
    };
    return (
        <main className="app-page-in min-h-(--app-page) min-w-0 px-4 pb-6 sm:px-6">
            <div className="@container flex min-h-(--app-page) min-w-0 flex-1 flex-col" ref={reflow}>
                <div className="border-b">
                    <PageBar title={list.title}>{pageActions}</PageBar>
                </div>
                <Kpis
                    assetValue={assetValue}
                    assetsTotal={assets.length}
                    cards={cards}
                    cardsValue={cardsValue}
                    checked={checked}
                    excludeAssetCodes={unpricedAssetBooks.map((book) => book.code)}
                    excludeAssets={unpricedAssetBooks.length > 0 ? assets.length - pricedAssets.length : 0}
                    excludeCodes={unpriced.map((book) => book.code)}
                    net={net}
                    netDelta={netDelta}
                    noOpen={noOpen}
                    phone={phone}
                    toCheck={toCheck}
                />
                {empty ? (
                    <EmptyAccounts />
                ) : (
                    <>
                        <TabsRow
                            archivedCount={archived.length}
                            booksCount={books.length}
                            onSearch={(next) => onSearch(next)}
                            onSort={saveSort}
                            openCount={listed.length}
                            sort={sort}
                            tab={tab}
                        />
                        <div data-flow="body" data-motion={swapped ? "dissolve" : undefined} key={tab}>
                            {booksOrArchive()}
                        </div>
                    </>
                )}
            </div>
        </main>
    );
}
