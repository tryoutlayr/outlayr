import { parseCsvAmount, parseCsvDate } from "@outlayr/money/csv-read";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { columnValues, decimalOf, FIELDS, ledgerInstant, missingNeeds, retargeted } from "@/lib/import-file";
import type { CsvFile, DateRead, Target } from "@/lib/import-file";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { transferAccounts } from "@/lib/transfer-create";
import { cn } from "@/lib/utils";

import { changeIntoAccount } from "./draft";
import type { Draft, DraftStore } from "./draft";
import { datesOf, knownFormat } from "./file-flow";
import { AccountPick, DraftMeta, draftName, NONE, useEntryDay } from "./file-parts";
import { FileShell, fileSteps, railSteps, StepFooter, StepTitle, useFileStepLabels } from "./file-shell";
import { SOURCE_ICON } from "./parts";

const ROW_LIMIT = 150;
const AMOUNT_FIELDS: readonly Target[] = ["amount", "amountIn", "amountOut", "balance"];

function useFieldOptions() {
    const { match } = useIntlayer("dashboard-import");
    return [...FIELDS, "skip" as const].map((field) => ({ label: match.field[field].value, value: field }));
}

const isTarget = (value: string): value is Target => value === "skip" || FIELDS.some((field) => field === value);

function orderOf(dates: DateRead | null, format: string | null) {
    if (dates?.kind === "ambiguous") {
        return "ambiguous";
    }
    if (format === null) {
        return "none";
    }
    if (format.startsWith("dd")) {
        return "dayFirst";
    }
    if (format.startsWith("MM")) {
        return "monthFirst";
    }
    return "other";
}

function signedTone(value: number) {
    if (value < 0) {
        return "text-app-danger-text";
    }
    if (value > 0) {
        return "text-app-income";
    }
    return "";
}

function dayRange(first: string, last: string) {
    if (first === last) {
        return first;
    }
    const [firstHead] = first.split(" ");
    const parts = last.split(" ");
    if (firstHead !== undefined && firstHead === parts[0] && parts.length > 1) {
        return `${first} to ${parts.slice(1).join(" ")}`;
    }
    return `${first} to ${last}`;
}

function exampleRange({
    dateColumn,
    date,
    file,
    format,
    ledger,
}: {
    dateColumn: number;
    date: ReturnType<typeof useDateFormat>;
    file: CsvFile;
    format: string;
    ledger: Ledger;
}) {
    const values = columnValues(file, dateColumn, file.rows.length)
        .map((value) => value.trim())
        .filter((value) => value !== "");
    const days = values
        .map((value) => {
            const parsed = parseCsvDate(value, format);
            if (parsed === null) {
                return null;
            }
            const at = ledgerInstant(parsed, ledger.offsetAt);
            return isoDay(at, ledger.offsetAt(at));
        })
        .filter((value): value is string => value !== null)
        .toSorted();
    const [first] = days;
    const last = days.at(-1);
    return first === undefined || last === undefined ? null : dayRange(date.day(first), date.day(last));
}

function FieldSelect({
    items,
    label,
    onPick,
    placeholder,
    value,
}: {
    items: readonly { label: string; value: string }[];
    label: string;
    onPick: (target: Target) => void;
    placeholder: string;
    value: string | null;
}) {
    return (
        <Select
            items={items}
            onValueChange={(next) => {
                if (next !== null && isTarget(next)) {
                    onPick(next);
                }
            }}
            value={value}
        >
            <SelectTrigger aria-label={label} className="w-full max-sm:h-11!">
                <SelectValue placeholder={placeholder} />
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

function MatchAccount({
    accountColumn,
    accounts,
    header,
    intoAccount,
    onPick,
}: {
    accountColumn: number;
    accounts: readonly { localId: string; name: string }[];
    header: readonly string[];
    intoAccount: string | null;
    onPick: (value: string | null) => void;
}) {
    const { match } = useIntlayer("dashboard-import");
    const navigate = useNavigate();
    if (accountColumn !== -1) {
        return (
            <p className="text-app-body text-app-ink leading-5 wrap-anywhere">
                {match.fromColumn({ column: header[accountColumn] ?? match.field.account.value })}
            </p>
        );
    }
    if (accounts.length === 0) {
        return (
            <div className="flex flex-col items-start gap-1">
                <b className="text-app-body text-app-ink font-medium">{match.noAccountTitle}</b>
                <span className="text-muted-foreground text-app-label leading-5">{match.noAccountNote}</span>
                <button
                    className="text-app-ink focus-visible:ring-app-tint/30 rounded-app-sm text-app-label mt-1 min-h-9 text-start font-medium outline-none hover:underline focus-visible:ring-2 max-sm:min-h-11"
                    onClick={() => navigate({ to: "/accounts" })}
                    type="button"
                >
                    {match.createAccount}
                </button>
            </div>
        );
    }
    return (
        <AccountPick
            extra={[{ label: match.none.value, value: NONE }]}
            onPick={(value) => onPick(value === NONE ? null : value)}
            plain
            placeholder={match.intoAccount.value}
            value={intoAccount ?? NONE}
        />
    );
}

export function MatchStep({
    draft,
    onCancel,
    onDifferentFile,
    store,
}: {
    draft: Draft;
    onCancel: () => void;
    onDifferentFile: () => void;
    store: DraftStore;
}) {
    const copy = useIntlayer("dashboard-import");
    const { columns, flow, match } = copy;
    const { ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const day = useEntryDay();
    const stepLabels = useFileStepLabels();
    const fieldOptions = useFieldOptions();
    const file: CsvFile = { header: draft.header, rows: draft.rows, width: draft.header.length };
    const dates = datesOf(file, draft.targets);
    const dateColumn = draft.targets.indexOf("date");
    const currencyColumn = draft.targets.indexOf("currency");
    const unreadable = dates?.kind === "unreadable";
    const ambiguous = dates?.kind === "ambiguous" ? dates : null;
    const chosen =
        ambiguous !== null && (draft.dateFormat === ambiguous.monthFirst || draft.dateFormat === ambiguous.dayFirst)
            ? draft.dateFormat
            : null;
    const previewFormat = ambiguous ? (chosen ?? null) : draft.dateFormat;
    const needs = missingNeeds(draft.targets);
    const accounts = transferAccounts(ledger.books);
    const accountColumn = draft.targets.indexOf("account");
    const required = 3 - needs.length;
    const ambiguousUnset = ambiguous !== null && chosen === null;
    const ready = needs.length === 0 && !unreadable && dates !== null && !ambiguousUnset;
    const order = fileSteps("csv");
    const rails = railSteps(order, "match", stepLabels);
    const intoAccount = draft.intoAccountId ?? null;

    const retarget = (column: number, target: Target) => {
        const targets = retargeted(draft.targets, column, target);
        const next = datesOf(file, targets);
        let dateFormat = knownFormat(next);
        if (next !== null && next.kind === "ambiguous") {
            // A new date column is a new question; the old answer belongs to the old column.
            const keptColumn = targets.indexOf("date") === dateColumn;
            const keepsOrder =
                keptColumn && (draft.dateFormat === next.monthFirst || draft.dateFormat === next.dayFirst);
            dateFormat = keepsOrder ? draft.dateFormat : null;
        }
        store.change({ dateFormat, targets });
    };

    const proceed = () => {
        store.change({ step: "resolve" });
    };

    const orderKind = orderOf(dates, draft.dateFormat);
    let orderLabel: ReactNode = draft.dateFormat ?? "–";
    if (orderKind === "ambiguous") {
        if (chosen === null) {
            orderLabel = match.needsChoice;
        } else {
            orderLabel = chosen === ambiguous?.dayFirst ? match.dayFirst : match.monthFirst;
        }
    } else if (orderKind === "dayFirst") {
        orderLabel = match.dayFirst;
    } else if (orderKind === "monthFirst") {
        orderLabel = match.monthFirst;
    }

    const decimal = decimalOf(
        file,
        draft.targets.flatMap((target, column) => (AMOUNT_FIELDS.includes(target) ? [column] : []))
    );
    const dateText = (raw: string) => {
        if (unreadable) {
            return match.unknownDate;
        }
        if (previewFormat === null) {
            return raw;
        }
        const parsed = parseCsvDate(raw, previewFormat);
        if (parsed === null) {
            return raw;
        }
        return day(ledgerInstant(parsed, ledger.offsetAt));
    };
    const amountText = (raw: string, target: Target, currency: string) => {
        const value = parseCsvAmount(raw, decimal);
        if (value === null) {
            return { className: "", text: raw };
        }
        if (target === "amount" || target === "amountIn") {
            return { className: signedTone(value), text: money(value, currency, "always") };
        }
        return {
            className: target === "balance" ? signedTone(value) : "",
            text: money(value, currency),
        };
    };

    const notice = (() => {
        if (!needs.length && !unreadable && ambiguous === null) {
            return null;
        }
        let dayFirstExample: string | null = null;
        let monthFirstExample: string | null = null;
        if (ambiguous !== null && dateColumn !== -1) {
            dayFirstExample = exampleRange({
                date,
                dateColumn,
                file,
                format: ambiguous.dayFirst,
                ledger,
            });
            monthFirstExample = exampleRange({
                date,
                dateColumn,
                file,
                format: ambiguous.monthFirst,
                ledger,
            });
        }
        return (
            <div className="mb-4 flex min-w-0 flex-col gap-3">
                {unreadable && dateColumn !== -1 ? (
                    <p className="text-app-body text-app-ink leading-5 wrap-anywhere">
                        {match.unreadableNotice({ column: draft.header[dateColumn] ?? "" })}
                    </p>
                ) : null}
                {needs.length > 0 ? (
                    <p className="text-app-body text-app-ink leading-5 wrap-anywhere">{match.chooseRequired}</p>
                ) : null}
                {ambiguous === null ? null : (
                    <div className="flex min-w-0 flex-col gap-2">
                        <p className="text-app-body text-app-ink leading-5">{match.whyAskPrompt}</p>
                        <ToggleGroup
                            aria-label={match.whichFirst.value}
                            className="h-10 w-full max-sm:h-11!"
                            onValueChange={(values) => {
                                const [value] = values;
                                if (value === ambiguous.dayFirst || value === ambiguous.monthFirst) {
                                    store.change({ dateFormat: value });
                                }
                            }}
                            value={chosen === null ? [] : [chosen]}
                            variant="segmented"
                        >
                            <ToggleGroupItem className="text-app-label h-full flex-1" value={ambiguous.dayFirst}>
                                <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-2">
                                    <span>{match.dayFirst}</span>
                                    {dayFirstExample === null ? null : (
                                        <span className="text-app-muted text-app-caption font-normal">
                                            · {dayFirstExample}
                                        </span>
                                    )}
                                </span>
                            </ToggleGroupItem>
                            <ToggleGroupItem className="text-app-label h-full flex-1" value={ambiguous.monthFirst}>
                                <span className="flex min-w-0 flex-wrap items-center justify-center gap-x-2">
                                    <span>{match.monthFirst}</span>
                                    {monthFirstExample === null ? null : (
                                        <span className="text-app-muted text-app-caption font-normal">
                                            · {monthFirstExample}
                                        </span>
                                    )}
                                </span>
                            </ToggleGroupItem>
                        </ToggleGroup>
                    </div>
                )}
            </div>
        );
    })();

    const shown = draft.rows.slice(0, ROW_LIMIT);
    const railAccount = (
        <div className="min-w-0">
            <h3 className="text-app-label text-app-ink mb-2 font-semibold">{match.intoAccount}</h3>
            <MatchAccount
                accountColumn={accountColumn}
                accounts={accounts}
                header={draft.header}
                intoAccount={intoAccount}
                onPick={(value) => changeIntoAccount(store, draft, value)}
            />
        </div>
    );

    return (
        <FileShell
            details={railAccount}
            facts={[
                {
                    label: match.requiredFields,
                    value: match.requiredCount({ count: String(required) }),
                },
                { label: match.dateOrder, value: orderLabel },
            ]}
            file={{
                mark: <Glyph className="text-app-ink" icon={SOURCE_ICON[draft.source]} size={26} />,
                meta: <DraftMeta draft={draft} />,
                name: draftName(draft),
            }}
            onBack={onDifferentFile}
            onCancel={onCancel}
            phoneTitle={stepLabels.match}
            step="match"
            steps={rails}
            summary={{
                meta: flow.stepCount({ n: 2, total: order.length }),
                name: draftName(draft),
            }}
        >
            <StepTitle>{match.title}</StepTitle>
            {notice}
            <div className="mb-3 flex min-w-0 items-center justify-between gap-3 @min-[56rem]:hidden">
                <h3 className="text-app-title text-app-ink min-w-0 font-semibold">{columns.firstRows}</h3>
                <span className="text-muted-foreground text-app-label flex-none whitespace-nowrap">
                    {match.required({ count: String(required) })}
                </span>
            </div>
            <section
                className="bg-app-group border-app-rule rounded-app-xl min-w-0 overflow-clip border"
                data-slot="card"
            >
                <div className="w-full overflow-x-auto">
                    <table className="w-full border-collapse text-start">
                        <thead>
                            <tr>
                                {draft.header.map((header, column) => {
                                    const target = draft.targets[column] ?? "skip";
                                    return (
                                        <th
                                            className="border-app-rule min-w-[150px] border-b px-3 pt-3 pb-2 text-start align-top font-normal max-sm:min-w-[104px] max-sm:px-2"
                                            key={column}
                                        >
                                            <span className="text-muted-foreground text-app-caption mb-1.5 block leading-4 font-medium wrap-anywhere">
                                                {header || match.pickField}
                                            </span>
                                            <FieldSelect
                                                items={fieldOptions}
                                                label={header || match.pickField.value}
                                                onPick={(next) => retarget(column, next)}
                                                placeholder={match.pickField.value}
                                                value={target === "skip" ? null : target}
                                            />
                                        </th>
                                    );
                                })}
                            </tr>
                        </thead>
                        <tbody>
                            {shown.map((row, rowIndex) => (
                                <tr className="border-app-rule border-b last:border-b-0" key={rowIndex}>
                                    {draft.header.map((_, column) => {
                                        const target = draft.targets[column] ?? "skip";
                                        const raw = row[column] ?? "";
                                        let content: ReactNode = raw;
                                        let tone = "";
                                        let figure = false;
                                        if (target === "date" && column === dateColumn) {
                                            content = dateText(raw);
                                            figure = true;
                                        } else if (AMOUNT_FIELDS.includes(target)) {
                                            const currency =
                                                (currencyColumn === -1 ? null : row[currencyColumn]?.trim()) ||
                                                ledger.currency;
                                            const amount = amountText(raw, target, currency);
                                            content = amount.text;
                                            tone = amount.className;
                                            figure = true;
                                        }
                                        return (
                                            <td
                                                className={cn(
                                                    "text-app-label text-app-ink h-[52px] px-3 align-middle wrap-anywhere max-sm:px-2",
                                                    figure && "dash-figure whitespace-nowrap",
                                                    tone
                                                )}
                                                key={column}
                                            >
                                                {content}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </section>
            <div className="mt-5 min-w-0 @min-[56rem]:hidden">{railAccount}</div>
            <StepFooter
                actions={
                    <>
                        <span className="hidden @min-[56rem]:inline-flex">
                            <Button
                                className="text-muted-foreground hover:text-app-ink"
                                onClick={onDifferentFile}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {match.chooseDifferent}
                            </Button>
                        </span>
                        <span className="@min-[56rem]:hidden">
                            <Button onClick={onDifferentFile} size="sm" type="button" variant="ghost">
                                {copy.back}
                            </Button>
                        </span>
                        <Button disabled={!ready} onClick={proceed} type="button" variant="default">
                            {copy.continue}
                        </Button>
                    </>
                }
                meta={flow.rowsColumns({
                    columns: String(draft.header.length),
                    rows: draft.rows.length.toLocaleString(),
                })}
            />
        </FileShell>
    );
}
