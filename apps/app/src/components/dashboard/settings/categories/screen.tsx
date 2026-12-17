import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import Idea01Icon from "@hugeicons/core-free-icons/Idea01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import PlusSignIcon from "@hugeicons/core-free-icons/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { suggestionsNotAdded } from "@outlayr/money/category-rules";
import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { createPortal } from "react-dom";
import { useIntlayer } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import { usePeriodTitle } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { liveCategories } from "@/lib/category-writes";
import { categoryBudgets } from "@/lib/dashboard-series";
import { periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import type { Period } from "@/lib/dashboard-series-period";
import { useDisplayFormat, metaFlag, useMeta } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { useSettingsFrame } from "../frame-context";
import { PageHeader, SettingsSection, Tray, useSaveSettings } from "../parts";
import { DeleteCategoryDialog } from "./delete-dialog";
import { CategoryEditor } from "./editor";
import type { EditorTarget } from "./editor";
import { categoryLines, categoryTree, INCOME_COLOR, MAX_EXPENSE_CATEGORIES } from "./model";
import type { Category } from "./model";
import { usePresetLabel } from "./preset-label";
import { ReorderList } from "./reorder";
import { useCategoryWrites } from "./write";

const PUSH = viewTransition("push-left");

function CategoryDot({ color }: { color: string | null }) {
    return (
        <span
            aria-hidden
            className="size-2.5 shrink-0 rounded-full"
            style={{ backgroundColor: color ?? "var(--color-app-muted)" }}
        />
    );
}

function RowActions({
    canDelete,
    onEdit,
    onSubcategory,
    row,
}: {
    canDelete: boolean;
    onEdit: () => void;
    onSubcategory?: () => void;
    row: Category;
}) {
    const copy = useIntlayer("dashboard-categories");
    const navigate = useNavigate();
    const [deleting, setDeleting] = useState(false);
    return (
        <>
            <DropdownMenu>
                <DropdownMenuTrigger
                    render={
                        <Button
                            aria-label={copy.more({ name: row.name ?? "" }).value}
                            className="text-app-muted max-sm:size-11"
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        />
                    }
                >
                    <HugeiconsIcon icon={MoreHorizontalIcon} size={17} />
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60" sideOffset={4}>
                    <DropdownMenuItem
                        onClick={() =>
                            navigate({
                                params: { categoryId: row.localId },
                                to: "/settings/categories/$categoryId",
                                viewTransition: PUSH,
                            })
                        }
                    >
                        {copy.open}
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={onEdit}>{copy.edit}</DropdownMenuItem>
                    {onSubcategory ? (
                        <DropdownMenuItem onClick={onSubcategory}>{copy.addSubcategory}</DropdownMenuItem>
                    ) : null}
                    {canDelete ? (
                        <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem onClick={() => setDeleting(true)} variant="destructive">
                                {copy.delete}
                            </DropdownMenuItem>
                        </>
                    ) : null}
                </DropdownMenuContent>
            </DropdownMenu>
            <DeleteCategoryDialog id={deleting ? row.localId : null} onClose={() => setDeleting(false)} />
        </>
    );
}

function CategoryLink({ child, row }: { child: boolean; row: Category }) {
    return (
        <Link
            className={cn(
                "focus-visible:ring-app-tint/25 rounded-app-xs flex min-w-0 items-center gap-2.5 py-1 font-medium outline-none",
                child && "ps-7"
            )}
            params={{ categoryId: row.localId }}
            to="/settings/categories/$categoryId"
            viewTransition={PUSH}
        >
            <CategoryDot color={row.color} />
            <span className="min-w-0 wrap-anywhere">{row.name}</span>
        </Link>
    );
}

/** Its own hook so the compiler keys the ledger scans on the side and period, not on reorder or editor state. */
function useCategoryFigures(income: boolean, period: Period) {
    const { ledger } = useDashboard();
    return { budgets: categoryBudgets(ledger, period), lines: categoryLines(ledger, income, period) };
}

export function Categories() {
    const copy = useIntlayer("dashboard-categories");
    const labelOf = usePresetLabel();
    const save = useSaveSettings();
    const { filters, ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const meta = useMeta();
    const writes = useCategoryWrites();
    const { actionSlot } = useSettingsFrame();
    const wide = useViewport({ atLeast: 64 });
    const [income, setIncome] = useState(false);
    const [periodKey, setPeriodKey] = useState(filters.period.key);
    const [reordering, setReordering] = useState(false);
    const { budgets, lines } = useCategoryFigures(income, periodOf(periodKey, ledger.firstDayOfMonth));
    const [editing, setEditing] = useState<EditorTarget | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const edit = (target: EditorTarget) => {
        setEditing(target);
        setEditorOpen(true);
    };

    const period = periodOf(periodKey, ledger.firstDayOfMonth);
    const rows = ledger.books.categories;
    const tree = categoryTree(rows, income);
    const sideRows = liveCategories(rows).filter((row) => row.income === income);
    const showSuggestions = metaFlag(meta, "categorySuggestions", true);
    const atExpenseCap = !income && liveCategories(rows).filter((row) => !row.income).length >= MAX_EXPENSE_CATEGORIES;
    const suggestions = suggestionsNotAdded(
        income,
        rows.filter((row) => row.deletedAt === null && row.income === income),
        labelOf
    );
    const spent = tree.reduce((sum, node) => sum + (lines.get(node.localId)?.spent ?? 0), 0);

    const newButton = (
        <span className="inline-flex" data-setting-field="categories.new">
            <Button
                className="max-sm:h-11"
                onClick={() => edit({ income, parentId: null })}
                size="sm"
                type="button"
                variant="default"
            >
                <HugeiconsIcon icon={PlusSignIcon} size={16} />
                {copy.newCategory}
            </Button>
        </span>
    );

    const suggestionsButton = (
        <span className="inline-flex" data-setting-field="categories.suggestions">
            <Button
                aria-pressed={showSuggestions}
                onClick={() => save({ categorySuggestions: String(!showSuggestions) })}
                size="sm"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={Idea01Icon} size={16} />
                {copy.suggestions}
            </Button>
        </span>
    );

    const reorderButton = (
        <span className="inline-flex" data-setting-field="categories.reorder">
            <Button onClick={() => setReordering(true)} size="sm" type="button" variant="ghost">
                <HugeiconsIcon icon={DragDropVerticalIcon} size={16} />
                {copy.reorder}
            </Button>
        </span>
    );

    const typeSwitch = (
        <ToggleGroup
            variant="segmented"
            aria-label={copy.type.value}
            className="w-[254px] auto-cols-fr grid-flow-col max-sm:w-auto max-sm:min-w-36 max-sm:flex-1"
            onValueChange={(next) => {
                const [value] = next;
                if (value === "expense" || value === "income") {
                    setIncome(value === "income");
                }
            }}
            value={[income ? "income" : "expense"]}
        >
            <ToggleGroupItem data-setting-field="categories.expense" value="expense">
                {copy.expense}
            </ToggleGroupItem>
            <ToggleGroupItem data-setting-field="categories.income" value="income">
                {copy.income}
            </ToggleGroupItem>
        </ToggleGroup>
    );

    const header = (
        <>
            {wide ? (
                <PageHeader
                    action={
                        tree.length === 0 ? null : (
                            <>
                                {suggestionsButton}
                                {reorderButton}
                                {newButton}
                            </>
                        )
                    }
                    title={copy.title}
                />
            ) : null}
            {!wide && actionSlot !== null && tree.length > 0 ? createPortal(newButton, actionSlot) : null}
            <StatusBars />
        </>
    );

    if (reordering) {
        const done = () => setReordering(false);
        return (
            <Tray>
                {wide ? (
                    <PageHeader
                        action={
                            <Button variant="default" className="max-sm:h-11" onClick={done} size="sm" type="button">
                                {copy.done}
                            </Button>
                        }
                        title={copy.reorderTitle}
                    />
                ) : (
                    <div className="border-app-rule flex min-h-12 items-center gap-2 border-b">
                        <Button
                            aria-label={copy.title.value}
                            className="-ms-2 max-sm:size-11"
                            onClick={done}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
                        </Button>
                        <span className="text-app-title min-w-0 flex-1 font-semibold wrap-anywhere">
                            {copy.reorderTitle}
                        </span>
                        <Button variant="default" className="max-sm:h-11" onClick={done} size="sm" type="button">
                            {copy.done}
                        </Button>
                    </div>
                )}
                <StatusBars />
                <div className="flex min-w-0 flex-col gap-3">
                    <ToggleGroup
                        variant="segmented"
                        aria-label={copy.type.value}
                        className="w-full auto-cols-fr grid-flow-col"
                        onValueChange={(next) => {
                            const [value] = next;
                            if (value === "expense" || value === "income") {
                                setIncome(value === "income");
                            }
                        }}
                        value={[income ? "income" : "expense"]}
                    >
                        <ToggleGroupItem className="max-sm:h-11" value="expense">
                            {copy.expense}
                        </ToggleGroupItem>
                        <ToggleGroupItem className="max-sm:h-11" value="income">
                            {copy.income}
                        </ToggleGroupItem>
                    </ToggleGroup>
                    {tree.length === 0 ? (
                        <Empty
                            action={
                                <Button
                                    variant="default"
                                    className="max-sm:h-11"
                                    data-setting-field="categories.new"
                                    onClick={() => edit({ income, parentId: null })}
                                    size="sm"
                                    type="button"
                                >
                                    <HugeiconsIcon icon={PlusSignIcon} size={16} />
                                    {copy.newCategory}
                                </Button>
                            }
                            body={copy.emptyLine}
                            kind="list"
                            title={copy.emptyTitle}
                        />
                    ) : (
                        <ReorderList tree={tree} />
                    )}
                </div>
                <CategoryEditor onClose={() => setEditorOpen(false)} open={editorOpen} target={editing} />
            </Tray>
        );
    }

    const lineCells = (row: Category, child = false) => {
        const line = lines.get(row.localId);
        const budget = budgets.get(row.localId);
        return (
            <>
                <TableCell align="end" className="w-20 pe-2 max-sm:w-16" numeric>
                    {line?.entries ?? 0}
                </TableCell>
                <TableCell align="end" className="whitespace-nowrap" numeric>
                    <span className={child ? "text-app-muted" : undefined}>
                        {money(line?.spent ?? 0, ledger.currency)}
                    </span>
                </TableCell>
                <TableCell align="end" className="max-sm:hidden">
                    {budget ? (
                        <span className="font-app-mono tabular-nums">{money(budget.limit, ledger.currency)}</span>
                    ) : (
                        <span className="text-app-muted">{copy.noBudget}</span>
                    )}
                </TableCell>
                <TableCell align="end" className="whitespace-nowrap max-sm:hidden">
                    {budget ? (
                        <span className={cn("font-app-mono tabular-nums", budget.overBudget && "text-app-spend")}>
                            {money(budget.remaining, ledger.currency)}
                        </span>
                    ) : null}
                </TableCell>
            </>
        );
    };

    return (
        <Tray>
            {header}
            <div className="flex min-w-0 flex-col gap-4">
                <div className="flex min-w-0 flex-col gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
                        {typeSwitch}
                        <span className="flex-1" />
                        <div className="flex shrink-0 items-center gap-1">
                            <Button
                                aria-label={copy.previousMonth.value}
                                className="max-sm:size-10"
                                onClick={() => setPeriodKey(shiftPeriodKey(periodKey, -1))}
                                size="icon-sm"
                                type="button"
                                variant="ghost"
                            >
                                <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
                            </Button>
                            <span className="text-app-label font-medium whitespace-nowrap">{periodTitle(period)}</span>
                            <Button
                                aria-label={copy.nextMonth.value}
                                className="max-sm:size-10"
                                disabled={periodKey >= filters.currentKey}
                                onClick={() => setPeriodKey(shiftPeriodKey(periodKey, 1))}
                                size="icon-sm"
                                type="button"
                                variant="ghost"
                            >
                                <HugeiconsIcon icon={ArrowRight01Icon} size={18} />
                            </Button>
                        </div>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-app-label text-app-muted">
                            {copy.categoryCount({ count: tree.length })}
                        </span>
                        <span className="text-app-label" data-setting-field="categories.spent">
                            {income
                                ? copy.receivedOnCard({
                                      amount: (
                                          <span className="font-app-mono tabular-nums">
                                              {money(spent, ledger.currency)}
                                          </span>
                                      ),
                                  })
                                : copy.spentOnCard({
                                      amount: (
                                          <span className="font-app-mono tabular-nums">
                                              {money(spent, ledger.currency)}
                                          </span>
                                      ),
                                  })}
                        </span>
                    </div>
                </div>
                {tree.length === 0 ? (
                    <Empty
                        action={
                            <Button
                                variant="default"
                                className="max-sm:h-11"
                                data-setting-field="categories.new"
                                onClick={() => edit({ income, parentId: null })}
                                size="sm"
                                type="button"
                            >
                                <HugeiconsIcon icon={PlusSignIcon} size={16} />
                                {copy.newCategory}
                            </Button>
                        }
                        body={copy.emptyLine}
                        kind="list"
                        title={copy.emptyTitle}
                    />
                ) : (
                    <Table aria-label={copy.title.value} className="max-sm:table-fixed">
                        <TableHeader>
                            <TableRow className="hover:bg-transparent">
                                <TableHead className="ps-0">{copy.category}</TableHead>
                                <TableHead
                                    align="end"
                                    className="w-20 pe-2 max-sm:w-16"
                                    data-setting-field="categories.entries"
                                >
                                    {copy.entries}
                                </TableHead>
                                <TableHead align="end" className="w-28">
                                    {income ? copy.earned : copy.spent}
                                </TableHead>
                                <TableHead
                                    align="end"
                                    className="w-28 max-sm:hidden"
                                    data-setting-field="categories.budget"
                                >
                                    {copy.budget}
                                </TableHead>
                                <TableHead
                                    align="end"
                                    className="w-24 max-sm:hidden"
                                    data-setting-field="categories.left"
                                >
                                    {copy.left}
                                </TableHead>
                                <TableHead className="w-10 pe-0" />
                            </TableRow>
                        </TableHeader>
                        <TableBody>
                            {tree.flatMap((node) => [
                                <TableRow className="h-11 max-sm:h-auto" key={node.localId}>
                                    <TableCell className="ps-0 align-middle">
                                        <CategoryLink child={false} row={node} />
                                    </TableCell>
                                    {lineCells(node)}
                                    <TableCell align="end" className="pe-0 align-middle">
                                        <RowActions
                                            canDelete={sideRows.length > 1}
                                            onEdit={() => edit({ doc: node })}
                                            onSubcategory={() => edit({ income: node.income, parentId: node.localId })}
                                            row={node}
                                        />
                                    </TableCell>
                                </TableRow>,
                                ...node.children.map((child) => (
                                    <TableRow className="h-11 max-sm:h-auto" key={child.localId}>
                                        <TableCell className="ps-0 align-middle">
                                            <CategoryLink child row={child} />
                                        </TableCell>
                                        {lineCells(child, true)}
                                        <TableCell align="end" className="pe-0 align-middle">
                                            <RowActions
                                                canDelete={sideRows.length > 1}
                                                onEdit={() => edit({ doc: child })}
                                                row={child}
                                            />
                                        </TableCell>
                                    </TableRow>
                                )),
                            ])}
                        </TableBody>
                    </Table>
                )}
                {tree.length > 0 ? (
                    <div className="border-app-rule flex items-center justify-between gap-2 border-t pt-3 lg:hidden">
                        {suggestionsButton}
                        {reorderButton}
                    </div>
                ) : null}
            </div>
            {showSuggestions && suggestions.length > 0 && !atExpenseCap ? (
                <SettingsSection
                    action={<span className="font-app-mono tabular-nums">{suggestions.length}</span>}
                    title={copy.suggested}
                >
                    <div className="flex flex-wrap gap-2 py-3">
                        {suggestions.map((preset) => (
                            <Button
                                key={preset.name}
                                onClick={() =>
                                    writes.add({
                                        color: income ? INCOME_COLOR : preset.color,
                                        emoji: null,
                                        icon: preset.icon,
                                        income,
                                        name: labelOf(preset.name),
                                        parentId: null,
                                        preset: preset.name,
                                    })
                                }
                                size="sm"
                                type="button"
                                variant="outline"
                            >
                                <HugeiconsIcon icon={PlusSignIcon} size={14} />
                                {labelOf(preset.name)}
                            </Button>
                        ))}
                    </div>
                </SettingsSection>
            ) : null}
            <CategoryEditor onClose={() => setEditorOpen(false)} open={editorOpen} target={editing} />
        </Tray>
    );
}
