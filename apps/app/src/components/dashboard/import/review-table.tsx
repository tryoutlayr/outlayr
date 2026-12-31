import InformationCircleIcon from "@hugeicons/core-free-icons/InformationCircleIcon";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useRowsEnter } from "@/components/dashboard/use-rows-enter";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { tidyLabel } from "@/lib/import-file";
import type { CategoryChoice } from "@/lib/import-plan";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { cn } from "@/lib/utils";

import { ROW_HEAD, ROW_WRAP } from "../recurring/row-style";
import { useEntryDay } from "./file-parts";
import { netTone } from "./history-detail";
import type { ModelRow } from "./model";
import { ReviewCategoryPick } from "./review-category";
import { IMPORT_ROW, importRowStyle } from "./row-motion";

const CELL = "h-[46px] px-3 py-0 align-middle text-app-label";
const RING_GAP = "after:inset-x-0! after:inset-y-[2.5px]!";

export function SelectAllBox({
    all,
    disabled,
    label,
    onSelect,
    some,
}: {
    all: boolean;
    disabled: boolean;
    label: string;
    onSelect: (checked: boolean) => void;
    some: boolean;
}) {
    return (
        <Checkbox
            aria-label={label}
            checked={some && !all ? "indeterminate" : all}
            className="after:-inset-3.5"
            disabled={disabled}
            onCheckedChange={(next) => onSelect(next === true)}
        />
    );
}

interface ReviewTableProps {
    accountLabel: (row: ModelRow) => ReactNode;
    bulk: boolean;
    disabled: boolean;
    focused: number | null;
    hasAccountColumn: boolean;
    onCategory: (row: ModelRow, choice: CategoryChoice) => void;
    onFocus: (index: number | null) => void;
    onImportAnyway: (row: ModelRow) => void;
    onSelect: (row: ModelRow, on: boolean, range: boolean) => void;
    onSelectAll: (on: boolean) => void;
    onSkipDuplicate: (row: ModelRow) => void;
    onTick: (row: ModelRow, on: boolean) => void;
    rows: readonly ModelRow[];
    selectable: readonly ModelRow[];
    selected: ReadonlySet<number>;
}

/**
 * The review table: inclusion checkboxes in normal mode, separate selection in bulk mode. Selection draws an
 * inset ring on all four sides with a 5px gap between adjacent rows; nothing is dimmed to indicate inclusion.
 */
export function ReviewTable({
    accountLabel,
    bulk,
    disabled,
    focused,
    hasAccountColumn,
    onCategory,
    onFocus,
    onImportAnyway,
    onSelect,
    onSelectAll,
    onSkipDuplicate,
    onTick,
    rows,
    selectable,
    selected,
}: ReviewTableProps) {
    const copy = useIntlayer("dashboard-import");
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { columns, review } = copy;
    const { money } = useDisplayFormat();
    const day = useEntryDay();
    // Locked from the start means the rows were on screen before saving began.
    const [replaced] = useState(disabled);
    const entering = useRowsEnter();
    const rowsEnter = replaced ? {} : entering;
    const allChecked =
        selectable.length > 0 && selectable.every((row) => (bulk ? selected.has(row.index) : row.ticked));
    const someChecked = selectable.some((row) => (bulk ? selected.has(row.index) : row.ticked));
    const selectableDisabled = disabled || selectable.length === 0;
    const selectLabel = bulk ? reviewCopy.review.selectAllNew.value : review.selectAll.value;

    const statusOf = (row: ModelRow) => {
        if (row.duplicate) {
            return row.ticked ? reviewCopy.status.included.value : copy.status.duplicate.value;
        }
        if (!row.ticked) {
            return reviewCopy.status.skipped.value;
        }
        return bulk ? reviewCopy.status.included.value : copy.status.new.value;
    };

    const isLit = (row: ModelRow) => (bulk && selected.has(row.index)) || focused === row.index;
    const columnsCount = hasAccountColumn ? 7 : 6;

    return (
        <>
            <div className="hidden @min-[56rem]:block">
                <Table {...rowsEnter} className={cn(bulk && "select-none")}>
                    <TableHeader>
                        <TableRow className="border-b-0 hover:bg-transparent">
                            <TableHead className="h-10 w-11 ps-4 pe-1">
                                <SelectAllBox
                                    all={allChecked}
                                    disabled={selectableDisabled}
                                    label={selectLabel}
                                    onSelect={onSelectAll}
                                    some={someChecked}
                                />
                            </TableHead>
                            <TableHead className="h-10 w-[86px] px-3">{columns.date}</TableHead>
                            <TableHead className="h-10 px-3">{columns.merchant}</TableHead>
                            {hasAccountColumn ? (
                                <TableHead className="h-10 px-3 max-md:hidden">{review.account}</TableHead>
                            ) : null}
                            <TableHead className="h-10 w-[22%] min-w-40 px-3">{columns.category}</TableHead>
                            <TableHead align="end" className="h-10 w-[112px] px-3">
                                {columns.amount}
                            </TableHead>
                            <TableHead align="end" className="h-10 w-[88px] ps-3 pe-4">
                                {bulk ? reviewCopy.status.importStatus : columns.status}
                            </TableHead>
                        </TableRow>
                    </TableHeader>
                    <TableBody data-flow-group>
                        {rows.map((row, index) => {
                            const duplicate = row.duplicate !== null;
                            const allowReason = duplicate && !bulk;
                            const chosen = selected.has(row.index);
                            const { ticked } = row;
                            return (
                                <FragmentRow
                                    accountLabel={accountLabel}
                                    allowReason={allowReason}
                                    bulk={bulk}
                                    columnsCount={columnsCount}
                                    day={day(row.at)}
                                    disabled={disabled || row.skippedAccount}
                                    focused={isLit(row)}
                                    hasAccountColumn={hasAccountColumn}
                                    index={index}
                                    key={row.index}
                                    money={money}
                                    onCategory={onCategory}
                                    onFocus={onFocus}
                                    onImportAnyway={onImportAnyway}
                                    onSelect={onSelect}
                                    onSkipDuplicate={onSkipDuplicate}
                                    onTick={onTick}
                                    row={row}
                                    selected={chosen}
                                    status={statusOf(row)}
                                    ticked={ticked}
                                />
                            );
                        })}
                    </TableBody>
                </Table>
            </div>
            <ul
                className={cn("group/rows flex flex-col @min-[56rem]:hidden", bulk && "select-none")}
                data-flow-group
                {...rowsEnter}
            >
                {rows.map((row, index) => {
                    const duplicate = row.duplicate !== null;
                    const allowReason = duplicate && !bulk;
                    const chosen = selected.has(row.index);
                    const { ticked } = row;
                    const duplicateChosen = duplicate && ticked;
                    return (
                        <li
                            className={cn(
                                ROW_WRAP,
                                ROW_HEAD,
                                RING_GAP,
                                IMPORT_ROW,
                                "flex items-start gap-2 border-b px-1 py-3"
                            )}
                            data-lit={isLit(row) || undefined}
                            data-row-head
                            key={row.index}
                            style={importRowStyle(index)}
                        >
                            <span className="flex size-11 flex-none items-center justify-center">
                                {bulk ? (
                                    <BulkCheck
                                        checked={chosen}
                                        disabled={disabled || row.skippedAccount}
                                        duplicate={duplicate}
                                        name={row.name}
                                        onSelect={(checked, range) => onSelect(row, checked, range)}
                                    />
                                ) : (
                                    <InclusionCheck
                                        checked={ticked}
                                        disabled={disabled || row.skippedAccount}
                                        duplicate={duplicate}
                                        name={row.name}
                                        onTick={(checked) => onTick(row, checked)}
                                    />
                                )}
                            </span>
                            <div className="min-w-0 flex-1">
                                <div className="flex min-w-0 items-baseline gap-2">
                                    <b className="text-app-body text-app-ink min-w-0 flex-1 font-medium wrap-anywhere">
                                        {row.name}
                                    </b>
                                    <span
                                        className={cn(
                                            "dash-figure text-app-body flex-none whitespace-nowrap",
                                            netTone(row.income ? row.amount : -row.amount)
                                        )}
                                    >
                                        {money(row.income ? row.amount : -row.amount, row.currency, "always")}
                                    </span>
                                </div>
                                <div className="mt-1 flex min-w-0 items-center gap-2">
                                    <ReviewCategoryPick
                                        choice={row.category}
                                        disabled={disabled || row.skippedAccount || (duplicate && !ticked)}
                                        income={row.income}
                                        newName={row.fileCategory === null ? null : tidyLabel(row.fileCategory)}
                                        onOpenChange={(open) => onFocus(open ? row.index : null)}
                                        onPick={(choice) => onCategory(row, choice)}
                                        title={row.name}
                                        variant="quiet"
                                    />
                                    <span className="text-muted-foreground text-app-label ms-auto flex shrink-0 flex-col items-end whitespace-nowrap">
                                        <span className="dash-figure">{day(row.at)}</span>
                                        {bulk ? statusOf(row) : null}
                                    </span>
                                </div>
                                {hasAccountColumn ? (
                                    <span className="text-muted-foreground text-app-label mt-1 block wrap-anywhere">
                                        {accountLabel(row)}
                                    </span>
                                ) : null}
                                {allowReason ? (
                                    <div className="mt-2 flex flex-col items-start gap-2">
                                        <span className="text-muted-foreground text-app-caption block">
                                            {duplicateChosen
                                                ? reviewCopy.review.duplicateIncludedShort
                                                : reviewCopy.review.duplicateReasonShort}
                                        </span>
                                        <Button
                                            className="text-app-ink self-start max-sm:min-h-11"
                                            disabled={disabled || row.skippedAccount}
                                            onClick={() =>
                                                duplicateChosen ? onSkipDuplicate(row) : onImportAnyway(row)
                                            }
                                            size="sm"
                                            type="button"
                                            variant="outline"
                                        >
                                            {duplicateChosen ? review.skip : review.importAnyway}
                                        </Button>
                                    </div>
                                ) : null}
                            </div>
                        </li>
                    );
                })}
            </ul>
        </>
    );
}

function InclusionCheck({
    checked,
    disabled,
    duplicate,
    name,
    onTick,
}: {
    checked: boolean;
    disabled: boolean;
    duplicate: boolean;
    name: string;
    onTick: (checked: boolean) => void;
}) {
    if (duplicate) {
        return <Checkbox aria-label={name} checked={checked} className="after:-inset-3.5" disabled />;
    }
    return (
        <Checkbox
            aria-label={name}
            checked={checked}
            className="after:-inset-3.5"
            disabled={disabled}
            onCheckedChange={(next) => onTick(next === true)}
        />
    );
}

function BulkCheck({
    checked,
    disabled,
    duplicate,
    name,
    onSelect,
}: {
    checked: boolean;
    disabled: boolean;
    duplicate: boolean;
    name: string;
    onSelect: (checked: boolean, range: boolean) => void;
}) {
    if (duplicate) {
        return <span aria-hidden className="size-4" />;
    }
    return (
        <Checkbox
            aria-label={name}
            checked={checked}
            className="after:-inset-3.5"
            disabled={disabled}
            onCheckedChange={(next, { event }) => onSelect(next === true, event?.shiftKey === true)}
        />
    );
}

function FragmentRow({
    accountLabel,
    allowReason,
    bulk,
    columnsCount,
    day,
    disabled,
    focused,
    hasAccountColumn,
    index,
    money,
    onCategory,
    onFocus,
    onImportAnyway,
    onSkipDuplicate,
    onTick,
    onSelect,
    row,
    selected,
    status,
    ticked,
}: {
    accountLabel: (row: ModelRow) => ReactNode;
    allowReason: boolean;
    bulk: boolean;
    columnsCount: number;
    day: string;
    disabled: boolean;
    focused: boolean;
    hasAccountColumn: boolean;
    index: number;
    money: (amount: number, currency: string, sign?: "always" | "auto") => string;
    onCategory: (row: ModelRow, choice: CategoryChoice) => void;
    onFocus: (index: number | null) => void;
    onImportAnyway: (row: ModelRow) => void;
    onSelect: (row: ModelRow, on: boolean, range: boolean) => void;
    onSkipDuplicate: (row: ModelRow) => void;
    onTick: (row: ModelRow, on: boolean) => void;
    row: ModelRow;
    selected: boolean;
    status: string;
    ticked: boolean;
}) {
    const reviewCopy = useIntlayer("dashboard-import-review");
    const { review } = useIntlayer("dashboard-import");
    const duplicate = row.duplicate !== null;
    return (
        <>
            <TableRow
                className={cn(ROW_WRAP, ROW_HEAD, RING_GAP, IMPORT_ROW, allowReason && "border-b-0")}
                data-lit={focused || undefined}
                data-row-head
                style={importRowStyle(index)}
            >
                <TableCell className="text-app-label h-[46px] w-11 ps-4 pe-1 align-middle">
                    {bulk ? (
                        <BulkCheck
                            checked={selected}
                            disabled={disabled}
                            duplicate={duplicate}
                            name={row.name}
                            onSelect={(checked, range) => onSelect(row, checked, range)}
                        />
                    ) : (
                        <InclusionCheck
                            checked={ticked}
                            disabled={disabled}
                            duplicate={duplicate}
                            name={row.name}
                            onTick={(checked) => onTick(row, checked)}
                        />
                    )}
                </TableCell>
                <TableCell className={cn(CELL, "text-muted-foreground whitespace-nowrap")}>
                    <span className="dash-figure">{day}</span>
                </TableCell>
                <TableCell className={cn(CELL, "max-w-0")}>
                    <span className="text-app-body text-app-ink block truncate font-medium">{row.name}</span>
                </TableCell>
                {hasAccountColumn ? (
                    <TableCell className={cn(CELL, "max-w-0")}>
                        <span className="text-muted-foreground block truncate">{accountLabel(row)}</span>
                    </TableCell>
                ) : null}
                <TableCell className={cn(CELL, "max-w-0")}>
                    <ReviewCategoryPick
                        choice={row.category}
                        disabled={disabled || (duplicate && !ticked)}
                        income={row.income}
                        newName={row.fileCategory === null ? null : tidyLabel(row.fileCategory)}
                        onOpenChange={(open) => onFocus(open ? row.index : null)}
                        onPick={(choice) => onCategory(row, choice)}
                        title={row.name}
                        variant="quiet"
                    />
                </TableCell>
                <TableCell
                    align="end"
                    className={cn(
                        CELL,
                        "dash-figure text-app-body! whitespace-nowrap",
                        netTone(row.income ? row.amount : -row.amount)
                    )}
                >
                    {money(row.income ? row.amount : -row.amount, row.currency, "always")}
                </TableCell>
                <TableCell className={cn(CELL, "text-muted-foreground whitespace-nowrap")}>
                    <span className="block text-right">{status}</span>
                </TableCell>
            </TableRow>
            {allowReason ? (
                <TableRow className="hover:bg-transparent">
                    <TableCell className={cn("text-app-label px-3 py-2.5 align-middle")} colSpan={columnsCount}>
                        <div className="flex flex-wrap items-center gap-2">
                            <Glyph className="text-muted-foreground flex-none" icon={InformationCircleIcon} size={15} />
                            <span className="text-muted-foreground min-w-0 flex-1">
                                {ticked
                                    ? reviewCopy.review.duplicateIncluded({ name: row.name })
                                    : reviewCopy.review.duplicateReason({ name: row.name })}
                            </span>
                            <Button
                                className="text-app-ink -me-1 font-medium"
                                disabled={disabled}
                                onClick={() => (ticked ? onSkipDuplicate(row) : onImportAnyway(row))}
                                size="sm"
                                type="button"
                                variant="ghost"
                            >
                                {ticked ? review.skip : review.importAnyway}
                            </Button>
                        </div>
                    </TableCell>
                </TableRow>
            ) : null}
        </>
    );
}
