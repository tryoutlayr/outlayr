import { useOnChange } from "@outlayr/shared/lifecycle";
import { RollingNumber } from "panelui-web/rolling-number";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useCategoryLook } from "@/components/dashboard/rules/parts";
import { Button } from "@/components/ui/button";
import { DateField } from "@/components/ui/date-field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { useNumberLocale } from "@/lib/exchange-locale";
import type { FaultyRow } from "@/lib/import-file";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { ROW_WRAP } from "../recurring/row-style";
import { useRowsEnter } from "../use-rows-enter";
import type { CurrencyTotals } from "./done-totals";
import { useEntryDay } from "./file-parts";
import { netTone } from "./history";
import { IMPORT_ROW, importRowStyle } from "./row-motion";

export interface Fix {
    amount: string;
    date: string;
    /** The date box holds unreadable text; the committed date stays so Escape can bring it back. */
    unreadable: boolean;
}
export const NO_FIX: Fix = { amount: "", date: "", unreadable: false };

export interface LatestEntry {
    amount: number;
    categoryId: string | null;
    currency: string | null;
    date: number;
    income: boolean;
    localId: string;
    note: string;
}

const HEAD = "h-10 px-3 text-app-caption! leading-4 font-medium first:ps-0 last:pe-0";
const CELL = "h-[46px] px-3 py-0 align-middle text-app-label first:ps-0 last:pe-0";

function FigureLines({ values }: { values: readonly { currency: string; value: string; tone?: string }[] }) {
    if (values.length === 1) {
        const [one] = values;
        return <span className={one?.tone}>{one?.value}</span>;
    }
    return (
        <span className="flex flex-col">
            {values.map((each) => (
                <span className={each.tone} key={each.currency}>
                    {each.value}
                </span>
            ))}
        </span>
    );
}

/**
 * Done's one KPI band: each number appears once. Phones get the account line and facts instead of the band.
 */
export function DoneFigures({
    accountName,
    byCurrency,
    currency,
    duplicates,
    written,
}: {
    accountName: ReactNode;
    byCurrency: readonly CurrencyTotals[];
    currency: string;
    duplicates: number;
    written: number;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { done } = copy;
    const { money } = useDisplayFormat();
    const numberLocale = useNumberLocale();
    const currencies = byCurrency.length > 0 ? byCurrency : [];
    const received = currencies.map((row) => ({
        currency: row.currency,
        tone: "text-app-income",
        value: money(row.in, row.currency),
    }));
    const spent = currencies.map((row) => ({
        currency: row.currency,
        tone: "text-app-danger-text",
        value: money(row.out, row.currency),
    }));
    const spentPhone = currencies.map((row) => ({
        currency: row.currency,
        tone: "text-app-danger-text",
        value: money(-row.out, row.currency, "always"),
    }));
    const net = currencies.map((row) => ({
        currency: row.currency,
        tone: "",
        value: money(row.net, row.currency, "always"),
    }));
    const netPhone = currencies.map((row) => ({
        currency: row.currency,
        tone: netTone(row.net),
        value: money(row.net, row.currency, "always"),
    }));
    const receivedNode =
        received.length > 0 ? (
            <FigureLines values={received} />
        ) : (
            <span className="text-app-income">{money(0, currency)}</span>
        );
    const spentNode =
        spent.length > 0 ? (
            <FigureLines values={spent} />
        ) : (
            <span className="text-app-danger-text">{money(0, currency)}</span>
        );
    const spentPhoneNode =
        spentPhone.length > 0 ? (
            <FigureLines values={spentPhone} />
        ) : (
            <span className="text-app-danger-text">{money(0, currency, "always")}</span>
        );
    const netNode = net.length > 0 ? <FigureLines values={net} /> : <span>{money(0, currency, "always")}</span>;
    const netPhoneNode =
        netPhone.length > 0 ? <FigureLines values={netPhone} /> : <span>{money(0, currency, "always")}</span>;
    const duplicateNote = duplicates > 0 ? done.duplicatesSkipped({ count: duplicates }) : done.noDuplicates;

    return (
        <>
            <div className="border-app-rule rounded-app-xl hidden grid-cols-4 border @min-[56rem]:grid">
                <div className="min-w-0 px-5 py-4">
                    <span className="text-app-label text-app-ink block">{reviewCopy.done.entriesImported}</span>
                    <span className="dash-figure text-app-figure mt-2 block leading-7 font-semibold">
                        <RollingNumber
                            duration={360}
                            format={{ maximumFractionDigits: 0 }}
                            locales={numberLocale}
                            value={written}
                        />
                    </span>
                    <span className="text-muted-foreground text-app-caption dash-figure mt-1 block">
                        {duplicateNote}
                    </span>
                </div>
                <div className="border-app-rule min-w-0 border-l px-5 py-4">
                    <span className="text-app-label text-app-ink block">{copy.flow.received}</span>
                    <span className="dash-figure text-app-figure mt-2 block leading-7 font-semibold">
                        {receivedNode}
                    </span>
                </div>
                <div className="border-app-rule min-w-0 border-l px-5 py-4">
                    <span className="text-app-label text-app-ink block">{copy.flow.spent}</span>
                    <span className="dash-figure text-app-figure mt-2 block leading-7 font-semibold">{spentNode}</span>
                </div>
                <div className="border-app-rule min-w-0 border-l px-5 py-4">
                    <span className="text-app-label text-app-ink block">{copy.flow.netChange}</span>
                    <span className="dash-figure text-app-figure mt-2 block leading-7 font-semibold">{netNode}</span>
                </div>
            </div>
            <div className="@min-[56rem]:hidden">
                <div className="flex items-baseline justify-between gap-3 py-3">
                    <b className="text-app-title text-app-ink min-w-0 font-semibold wrap-anywhere">{accountName}</b>
                    <span className="dash-figure text-app-body flex-none">
                        {reviewCopy.done.importedCount({ count: written })}
                    </span>
                </div>
                <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-t border-b">
                    <span className="text-app-body text-muted-foreground">{copy.flow.received}</span>
                    <span className="dash-figure text-app-body text-app-income">{receivedNode}</span>
                </div>
                <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b">
                    <span className="text-app-body text-muted-foreground">{copy.flow.spent}</span>
                    <span className="dash-figure text-app-body text-app-danger-text">{spentPhoneNode}</span>
                </div>
                <div className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b">
                    <span className="text-app-body text-muted-foreground">{copy.flow.netChange}</span>
                    <span className="dash-figure text-app-body">{netPhoneNode}</span>
                </div>
            </div>
        </>
    );
}

function CategoryLabel({ id }: { id: string | null }) {
    const { importing } = useIntlayer("dashboard-import");
    const look = useCategoryLook();
    const found = id === null ? null : look(id);
    if (!found) {
        return <span className="text-muted-foreground">{importing.noCategory}</span>;
    }
    return <span className="min-w-0 wrap-anywhere">{found.name}</span>;
}

/**
 * Done's breakdown with the Where it went / Latest entries switch. The switch only appears on a clean
 * standing import, so a repaired or skipped batch keeps the full category table.
 */
export function DoneBreakdown({
    byCurrency,
    canLatest,
    currency,
    entries,
}: {
    byCurrency: readonly CurrencyTotals[];
    canLatest: boolean;
    currency: string;
    entries: readonly LatestEntry[];
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const [view, setView] = useState<"latest" | "where">("where");
    const rowsEnter = useRowsEnter();
    const { done, history } = copy;
    const { money } = useDisplayFormat();
    const shown = canLatest ? view : "where";
    const singleCurrency = byCurrency.length === 1 ? (byCurrency[0]?.currency ?? null) : null;
    let toggle: ReactNode = null;
    if (canLatest) {
        toggle =
            shown === "latest" ? (
                <Button
                    className="text-app-ink max-sm:min-h-11"
                    onClick={() => setView("where")}
                    size="sm"
                    type="button"
                    variant="outline"
                >
                    {done.whereItWent}
                </Button>
            ) : (
                <Button
                    className="text-app-ink max-sm:min-h-11"
                    onClick={() => setView("latest")}
                    size="sm"
                    type="button"
                    variant="ghost"
                >
                    {history.latestEntries}
                </Button>
            );
    }

    return (
        <section className="mt-6">
            <div className="flex min-h-10 flex-wrap items-center justify-between gap-x-3 gap-y-1 pb-3">
                <h3 className="text-app-title text-app-ink leading-6 font-semibold">
                    {shown === "latest" ? history.latestEntries : done.whereItWent}
                </h3>
                <div className="flex items-center gap-3">
                    {toggle}
                    {shown === "where" && singleCurrency ? (
                        <code className="text-app-label text-muted-foreground hidden @min-[56rem]:inline">
                            {singleCurrency}
                        </code>
                    ) : null}
                </div>
            </div>
            {shown === "latest" ? (
                <LatestEntries currency={currency} entries={entries} />
            ) : (
                <>
                    <div className="hidden @min-[56rem]:block">
                        <Table {...rowsEnter}>
                            <TableHeader>
                                <TableRow className="border-b-0 hover:bg-transparent">
                                    <TableHead className={`${HEAD} w-[40%]`}>{copy.columns.category}</TableHead>
                                    <TableHead className={`${HEAD} w-[14%]`}>{copy.columns.entries}</TableHead>
                                    <TableHead className={`${HEAD} w-[28%]`}>
                                        {reviewCopy.done.shareOfSpending}
                                    </TableHead>
                                    <TableHead align="end" className={HEAD}>
                                        {copy.columns.amount}
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {byCurrency.map((group) => (
                                    <CurrencyRows
                                        currencyGroup={group}
                                        many={byCurrency.length > 1}
                                        money={money}
                                        showNet={false}
                                        key={group.currency}
                                    />
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                    <div className="@min-[56rem]:hidden">
                        {byCurrency.map((group) => (
                            <div className="group/rows" key={group.currency} {...rowsEnter}>
                                {byCurrency.length > 1 ? (
                                    <div className="text-muted-foreground text-app-label border-app-rule flex min-h-9 items-center border-b font-medium">
                                        {group.currency}
                                    </div>
                                ) : null}
                                {group.categories.map((category, index) => (
                                    <div
                                        className={cn(
                                            ROW_WRAP,
                                            IMPORT_ROW,
                                            "border-app-rule flex min-h-11 items-center justify-between gap-3 border-b"
                                        )}
                                        key={`${group.currency}-${category.id ?? "none"}`}
                                        style={importRowStyle(index)}
                                    >
                                        <span className="text-muted-foreground text-app-body min-w-0">
                                            <CategoryLabel id={category.id} />
                                        </span>
                                        <span className="dash-figure text-app-body text-app-danger-text flex-none whitespace-nowrap">
                                            {money(-category.amount, group.currency, "always")}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        ))}
                    </div>
                </>
            )}
        </section>
    );
}

function CurrencyRows({
    currencyGroup,
    many,
    money,
    showNet,
}: {
    currencyGroup: CurrencyTotals;
    many: boolean;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    showNet: boolean;
}) {
    const copy = useIntlayer("dashboard-import");
    const { done } = copy;
    return (
        <>
            {many ? (
                <TableRow className="border-b-0 hover:bg-transparent">
                    <TableCell className={`${CELL} text-muted-foreground font-medium`} colSpan={4}>
                        {currencyGroup.currency}
                    </TableCell>
                </TableRow>
            ) : null}
            {currencyGroup.categories.map((category, index) => (
                <TableRow
                    className={IMPORT_ROW}
                    key={`${currencyGroup.currency}-${category.id ?? "none"}`}
                    style={importRowStyle(index)}
                >
                    <TableCell className={cn(CELL, "max-w-0")}>
                        <span className="text-app-body text-app-ink block">
                            <CategoryLabel id={category.id} />
                        </span>
                    </TableCell>
                    <TableCell className={cn(CELL, "text-app-ink")}>
                        <span className="dash-figure">{category.count.toLocaleString()}</span>
                    </TableCell>
                    <TableCell className={cn(CELL, "whitespace-nowrap")}>
                        <span className="flex items-center gap-3">
                            <span className="bg-app-fill block h-1.5 w-24 flex-none overflow-hidden rounded-full">
                                <i
                                    className="bg-app-ink/70 app-bar-grow-in block h-full rounded-full"
                                    style={{
                                        animationDelay: `${index * 40}ms`,
                                        width: `${Math.max(2, Math.min(100, category.share * 100))}%`,
                                    }}
                                />
                            </span>
                            <span className="dash-figure text-app-label w-10">{Math.round(category.share * 100)}%</span>
                        </span>
                    </TableCell>
                    <TableCell
                        align="end"
                        className={cn(CELL, "dash-figure text-app-body! text-app-danger-text whitespace-nowrap")}
                    >
                        {money(-category.amount, currencyGroup.currency, "always")}
                    </TableCell>
                </TableRow>
            ))}
            {showNet ? (
                <TableRow className="border-b-0">
                    <TableCell className={`${CELL} font-medium`}>{done.whereItWent}</TableCell>
                    <TableCell className={CELL} />
                    <TableCell className={CELL} />
                    <TableCell align="end" className={`${CELL} dash-figure`}>
                        {money(currencyGroup.net, currencyGroup.currency, "always")}
                    </TableCell>
                </TableRow>
            ) : null}
        </>
    );
}

function LatestEntries({ currency, entries }: { currency: string; entries: readonly LatestEntry[] }) {
    const { money } = useDisplayFormat();
    const day = useEntryDay();
    const rowsEnter = useRowsEnter();
    return (
        <ul className="border-app-rule group/rows border-b" {...rowsEnter}>
            {entries.map((entry, index) => (
                <li
                    className={cn(
                        ROW_WRAP,
                        IMPORT_ROW,
                        "border-app-rule flex min-h-14 items-center gap-3 border-b px-3 py-2 last:border-b-0 max-sm:px-0.5"
                    )}
                    key={entry.localId}
                    style={importRowStyle(index)}
                >
                    <span className="dash-figure text-muted-foreground text-app-label flex-none whitespace-nowrap">
                        {day(entry.date)}
                    </span>
                    <span className="min-w-0 flex-1">
                        <b className="text-app-body text-app-ink block font-medium wrap-anywhere">{entry.note}</b>
                        {entry.categoryId === null ? null : (
                            <small className="text-muted-foreground text-app-caption block">
                                <CategoryLabel id={entry.categoryId} />
                            </small>
                        )}
                    </span>
                    <span
                        className={cn(
                            "dash-figure text-app-body flex-none whitespace-nowrap",
                            entry.income ? "text-app-income" : "text-app-danger-text"
                        )}
                    >
                        {money(entry.income ? entry.amount : -entry.amount, entry.currency ?? currency, "always")}
                    </span>
                </li>
            ))}
        </ul>
    );
}

/** The damaged rows from Done with their fix controls and the Retry their corrections unlock. */
export function FaultyRows({
    fixes,
    faulty,
    frozen,
    onFix,
    onLeave,
    onRetry,
    retryFailed,
    retryCount,
    saving,
}: {
    faulty: readonly FaultyRow[];
    fixes: Readonly<Record<number, Fix>>;
    frozen: boolean;
    onFix: (index: number, change: Partial<Fix>) => void;
    onLeave: () => void;
    onRetry: () => void;
    retryFailed: boolean;
    retryCount: number;
    saving: boolean;
}) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const rowsEnter = useRowsEnter();
    const { done } = copy;
    const retryRef = useRef<HTMLButtonElement | null>(null);
    let state: "pending" | "failed" | "ready" = "ready";
    if (saving) {
        state = "pending";
    } else if (retryFailed) {
        state = "failed";
    }
    useOnChange([state], () => {
        if (state === "failed") {
            retryRef.current?.focus();
        }
    });

    const skipLabel =
        faulty.length === 2 ? reviewCopy.done.skipBoth : reviewCopy.done.skipRows({ count: faulty.length });
    const shownRetry = retryCount === 0 ? faulty.length : retryCount;
    const retryLabel = shownRetry === 1 ? done.retryOne : done.retryRows({ count: shownRetry });
    const canRetry = retryCount > 0 && !saving;
    let stateNotice: ReactNode = null;
    if (state === "pending") {
        stateNotice = (
            <div className="border-app-rule text-app-label border-t py-3">{reviewCopy.done.repairPending}</div>
        );
    } else if (state === "failed") {
        stateNotice = (
            <div className="border-app-rule text-app-label border-t py-3">{reviewCopy.done.repairFailed}</div>
        );
    }

    const control = (row: FaultyRow) => {
        const fix = fixes[row.index] ?? NO_FIX;
        if (row.fault === "date") {
            return (
                <span className="block w-full max-w-52 [&_button]:max-sm:min-h-11">
                    <DateField
                        ariaLabel={reviewCopy.done.invalidDate.value}
                        disabled={frozen || saving}
                        onInvalid={(unreadable) => onFix(row.index, { unreadable })}
                        onValue={(date) => onFix(row.index, { date: date ?? "" })}
                        optional
                        rail={false}
                        value={fix.date || null}
                    />
                </span>
            );
        }
        return (
            <Input
                aria-label={reviewCopy.done.invalidAmount.value}
                className="dash-figure w-full max-w-52 max-sm:min-h-11"
                disabled={frozen || saving}
                inputMode="decimal"
                onChange={(event) => onFix(row.index, { amount: event.target.value })}
                placeholder={done.amountPlaceholder.value}
                value={fix.amount}
            />
        );
    };

    return (
        <section className="mt-6">
            <h3 className="text-app-title text-app-ink leading-6 font-semibold">
                {reviewCopy.done.repairsTitle({ count: faulty.length })}
            </h3>
            <div className="mt-3 hidden @min-[56rem]:block">
                <Table {...rowsEnter}>
                    <TableHeader>
                        <TableRow className="border-b-0 hover:bg-transparent">
                            <TableHead className={`${HEAD} w-[20%]`}>{copy.columns.dateInFile}</TableHead>
                            <TableHead className={`${HEAD} w-[24%]`}>{copy.columns.merchant}</TableHead>
                            <TableHead className={`${HEAD} w-[22%]`}>{reviewCopy.done.problem}</TableHead>
                            <TableHead className={HEAD}>{reviewCopy.done.correction}</TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody>
                        {faulty.map((row, index) => (
                            <TableRow className={IMPORT_ROW} key={row.index} style={importRowStyle(index)}>
                                <TableCell className={`${CELL} dash-figure text-muted-foreground whitespace-nowrap`}>
                                    {row.dateText || "–"}
                                </TableCell>
                                <TableCell className={`${CELL} max-w-0`}>
                                    <b className="text-app-body text-app-ink block font-medium wrap-anywhere">
                                        {row.label}
                                    </b>
                                </TableCell>
                                <TableCell className={`${CELL} whitespace-nowrap`}>
                                    {row.fault === "date" ? reviewCopy.done.invalidDate : reviewCopy.done.invalidAmount}
                                </TableCell>
                                <TableCell className={CELL}>{control(row)}</TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </div>
            <ul className="@min-[56rem]:hidden" {...rowsEnter}>
                {faulty.map((row, index) => (
                    <li
                        className={cn(ROW_WRAP, IMPORT_ROW, "border-app-rule border-b py-3")}
                        key={row.index}
                        style={importRowStyle(index)}
                    >
                        <div className="flex items-baseline justify-between gap-3">
                            <b className="text-app-body text-app-ink min-w-0 font-medium wrap-anywhere">{row.label}</b>
                            <span className="dash-figure text-muted-foreground text-app-label flex-none">
                                {row.dateText || "–"}
                            </span>
                        </div>
                        <div className="text-app-label mt-1">
                            {row.fault === "date" ? reviewCopy.done.invalidDate : reviewCopy.done.invalidAmount}
                        </div>
                        <div className="mt-2">{control(row)}</div>
                    </li>
                ))}
            </ul>
            {stateNotice}
            <div className="flex min-h-11 flex-wrap items-center justify-between gap-2 pt-3">
                {state === "pending" ? (
                    <span />
                ) : (
                    <Button
                        className="text-app-ink -ms-2 px-2 max-sm:min-h-11"
                        disabled={saving}
                        onClick={onLeave}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {skipLabel}
                    </Button>
                )}
                <Button
                    className="max-sm:min-h-11"
                    disabled={!canRetry}
                    onClick={onRetry}
                    ref={retryRef}
                    type="button"
                    variant="default"
                >
                    {retryLabel}
                </Button>
            </div>
        </section>
    );
}

export function Notice({ action, children, detail }: { action?: ReactNode; children: ReactNode; detail?: ReactNode }) {
    return (
        <div className="border-app-rule flex min-h-[60px] flex-wrap items-center gap-3 border-b py-3">
            <div className="min-w-0 flex-1">
                <b className="text-app-body text-app-ink block font-medium wrap-anywhere">{children}</b>
                {detail ? (
                    <span className="text-muted-foreground text-app-label block leading-5 wrap-anywhere">{detail}</span>
                ) : null}
            </div>
            {action}
        </div>
    );
}
