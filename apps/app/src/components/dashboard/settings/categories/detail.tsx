import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { BUDGET_TYPE } from "@outlayr/money/budget-window";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { BudgetMeter, TodayLabel } from "@/components/dashboard/budgets/budget-meter";
import { cadenceOf } from "@/components/dashboard/budgets/cadence";
import { todayShareOf, usedShareOf } from "@/components/dashboard/budgets/meter-share";
import { budgetOf } from "@/components/dashboard/budgets/model";
import { Empty } from "@/components/dashboard/home/empty";
import { useDateFormat, usePeriodTitle, useRangeTitle } from "@/components/dashboard/home/format";
import { useInstallmentLabel } from "@/components/dashboard/installments/row-label";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { BarChart } from "@/components/ui/bar-chart";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { liveCategories } from "@/lib/category-writes";
import { categoryBudget } from "@/lib/dashboard-series";
import { shownOf } from "@/lib/dashboard-series-ledger";
import type { LedgerRow } from "@/lib/dashboard-series-ledger";
import { periodOf, shiftPeriodKey } from "@/lib/dashboard-series-period";
import { useNumberLocale } from "@/lib/exchange-locale";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";
import { useViewport } from "@/lib/viewport";

import { PageHeader, ParentRow, StatStrip, Tray, SettingsSection } from "../parts";
import { CategoryEditor } from "./editor";
import type { EditorTarget } from "./editor";
import { categoryFigures, limitFigures } from "./model";

const ENTRIES_SHOWN = 10;
const CELL = "whitespace-nowrap";
const NUMERIC = "font-app-mono tabular-nums";

function PeriodNav({
    disabledNext,
    label,
    onNext,
    onPrev,
}: {
    disabledNext: boolean;
    label: string;
    onNext: () => void;
    onPrev: () => void;
}) {
    const copy = useIntlayer("dashboard-categories");
    return (
        <div className="flex items-center gap-1">
            <Button
                aria-label={copy.previousMonth.value}
                className="max-sm:size-11"
                onClick={onPrev}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
            </Button>
            <span className="text-app-label font-medium whitespace-nowrap">{label}</span>
            <Button
                aria-label={copy.nextMonth.value}
                className="max-sm:size-11"
                disabled={disabledNext}
                onClick={onNext}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={ArrowRight01Icon} size={18} />
            </Button>
        </div>
    );
}

function Money({ children, muted = false }: { children: ReactNode; muted?: boolean }) {
    return <span className={muted ? `${NUMERIC} text-app-muted` : NUMERIC}>{children}</span>;
}

export function CategoryDetail({ categoryId }: { categoryId: string }) {
    const copy = useIntlayer("dashboard-categories");
    const { filters, ledger } = useDashboard();
    const { money } = useDisplayFormat();
    const amountOf = (row: LedgerRow) => {
        const shown = shownOf(ledger, row);
        return money(shown.amount, shown.currency);
    };
    const percent = wholePercentFormat(useNumberLocale());
    const date = useDateFormat();
    const installmentLabel = useInstallmentLabel();
    const wide = useViewport({ atLeast: 64 });
    const periodTitle = usePeriodTitle(ledger.firstDayOfMonth, filters.currentKey);
    const rangeTitle = useRangeTitle();
    const [key, setKey] = useState(filters.currentKey);
    const [editing, setEditing] = useState<EditorTarget | null>(null);
    const [editorOpen, setEditorOpen] = useState(false);
    const edit = (target: EditorTarget) => {
        setEditing(target);
        setEditorOpen(true);
    };
    const period = periodOf(key, ledger.firstDayOfMonth);

    const live = liveCategories(ledger.books.categories);
    const category = live.find((row) => row.localId === categoryId);
    const budget = category ? categoryBudget(ledger, category.localId, period) : null;
    const figures = category ? categoryFigures(ledger, category, period, budget) : null;

    if (!category || !figures) {
        return (
            <Tray>
                {wide ? (
                    <PageHeader title={copy.title} />
                ) : (
                    <ParentRow backTo="/settings/categories" title={copy.title} />
                )}
                <StatusBars />
                <Empty
                    action={
                        <Button
                            render={
                                <Link
                                    to="/settings/categories"
                                    viewTransition={viewTransition("push-left", { back: true })}
                                />
                            }
                            size="sm"
                            variant="outline"
                        >
                            {copy.title}
                        </Button>
                    }
                    kind="list"
                    title={copy.notFound}
                />
            </Tray>
        );
    }

    const children = live
        .filter((row) => row.parentId === category.localId)
        .toSorted((a, b) => a.sortOrder - b.sortOrder);
    const childTotal = (id: string) =>
        figures.parts.filter((row) => row.categoryId === id).reduce((sum, row) => sum + row.amount, 0);
    const unfiled = figures.parts
        .filter((row) => row.categoryId === category.localId)
        .reduce((sum, row) => sum + row.amount, 0);
    const color = category.color ?? "var(--chart-1)";
    const past = category.color ? `color-mix(in srgb, ${category.color} 45%, transparent)` : "var(--chart-2)";
    const months = figures.months.map((month) => {
        const title = date.month(month.key);
        return {
            amount: month.amount,
            fill: month.key === key ? color : past,
            key: month.key,
            label: title.slice(0, 3),
            title,
        };
    });
    const shown = figures.rows.slice(0, ENTRIES_SHOWN);
    const names = ledger.categories;
    const todayShare = budget ? todayShareOf(budget, ledger.today, period) : null;
    const cadence = cadenceOf(budgetOf(ledger, category.localId)?.type ?? BUDGET_TYPE.month);
    const budgetName = copy.budgetName[cadence];
    const spentIn = budget && (cadence !== "month" || budget.from !== period.from) ? rangeTitle(budget) : null;
    const limits = budget ? limitFigures(budget, ledger.currency) : null;
    let limitCaption: ReactNode = undefined;
    if (budget && limits && limits.left !== null) {
        const amount = money(Math.abs(limits.left), ledger.currency);
        limitCaption = budget.overBudget ? copy.over({ amount }) : copy.under({ amount });
    }
    const editButton = (
        <span className="inline-flex" data-setting-field="categories.edit">
            <Button
                className="max-sm:h-11"
                onClick={() => edit({ doc: category })}
                size="sm"
                type="button"
                variant="ghost"
            >
                {copy.edit}
            </Button>
        </span>
    );
    const nav = (
        <PeriodNav
            disabledNext={key >= filters.currentKey}
            label={periodTitle(period)}
            onNext={() => setKey(shiftPeriodKey(key, 1))}
            onPrev={() => setKey(shiftPeriodKey(key, -1))}
        />
    );

    return (
        <>
            <Tray>
                {wide ? (
                    <>
                        <PageHeader action={editButton} title={category.name} />
                        <StatusBars />
                        <div className="border-app-rule flex min-h-12 items-center justify-between gap-3 border-b">
                            <Link
                                className="text-app-title rounded-app-xs inline-flex min-w-0 items-center gap-2 font-semibold"
                                to="/settings/categories"
                                viewTransition={viewTransition("push-left", { back: true })}
                            >
                                <HugeiconsIcon icon={ArrowLeft01Icon} size={18} />
                                <span className="wrap-anywhere">{copy.title}</span>
                            </Link>
                            {nav}
                        </div>
                    </>
                ) : (
                    <>
                        <ParentRow
                            action={
                                <>
                                    {nav}
                                    {editButton}
                                </>
                            }
                            backTo="/settings/categories"
                            title={category.name}
                        />
                        <StatusBars />
                    </>
                )}
                <div>
                    <StatStrip
                        items={[
                            {
                                caption: (
                                    <>
                                        {spentIn ? `${spentIn} · ` : null}
                                        {(category.income ? copy.ofIncome : copy.ofSpending)({
                                            percent: percent(figures.share),
                                        })}
                                    </>
                                ),
                                label: category.income ? copy.earned : copy.spent,
                                value: <Money>{money(figures.spent, ledger.currency)}</Money>,
                            },
                            {
                                caption: limitCaption,
                                label: copy.limit,
                                value: limits ? (
                                    <Money>{money(limits.limit.amount, limits.limit.currency)}</Money>
                                ) : (
                                    <span className="text-app-muted font-normal">{copy.noLimit}</span>
                                ),
                            },
                            {
                                caption: copy.typicalHint,
                                label: copy.typical,
                                value: (
                                    <Money>
                                        {figures.typical === null ? "-" : money(figures.typical, ledger.currency)}
                                    </Money>
                                ),
                            },
                            {
                                caption: copy.allTime({ count: figures.allTime }),
                                label: copy.entries,
                                value: <Money>{String(figures.count)}</Money>,
                            },
                        ]}
                    />
                    {budget && !budget.ownLimit ? (
                        <div className="border-app-rule border-b py-3">
                            <div className="flex items-center justify-between gap-3">
                                <span className="text-app-muted text-app-label">{budgetName}</span>
                                <span className="text-app-label font-app-mono tabular-nums">
                                    {percent(usedShareOf(budget.effectiveLimit, budget.spent))}
                                </span>
                            </div>
                            <div className="mt-2">
                                {todayShare === null ? null : (
                                    <TodayLabel className="text-app-caption mb-2.5" share={todayShare} />
                                )}
                                <BudgetMeter
                                    className="bg-app-track h-1.5"
                                    color="var(--color-app-ink)"
                                    left={budget.remaining}
                                    limit={budget.effectiveLimit}
                                    name={budgetName.value}
                                    spent={budget.spent}
                                    todayShare={todayShare}
                                />
                            </div>
                        </div>
                    ) : null}
                </div>
                <div
                    className={
                        category.parentId === null
                            ? "grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,320px)]"
                            : "grid gap-5"
                    }
                >
                    <SettingsSection title={copy.last5}>
                        <div className="py-2">
                            <BarChart
                                aspect={2.4}
                                bars={months}
                                formatValue={(value) => money(value, ledger.currency)}
                                label={copy.last5.value}
                                name={copy.spent.value}
                            />
                        </div>
                    </SettingsSection>
                    {category.parentId === null ? (
                        <SettingsSection
                            action={
                                <span className="inline-flex" data-setting-field="categories.addSubcategory">
                                    <Button
                                        className="text-app-ink max-sm:h-11"
                                        onClick={() => edit({ income: category.income, parentId: category.localId })}
                                        size="sm"
                                        type="button"
                                        variant="ghost"
                                    >
                                        {copy.addSubcategory}
                                    </Button>
                                </span>
                            }
                            title={copy.subcategories}
                        >
                            {children.length === 0 ? (
                                <p className="text-app-muted text-app-label py-4 text-center">{copy.noSubcategories}</p>
                            ) : (
                                <>
                                    {children.map((child) => (
                                        <Link
                                            className="border-app-rule text-app-body hover:bg-app-hover flex min-h-11 items-center gap-3 border-b py-2.5 last:border-b-0 focus-visible:-outline-offset-2"
                                            key={child.localId}
                                            params={{ categoryId: child.localId }}
                                            to="/settings/categories/$categoryId"
                                            viewTransition={viewTransition("push-left")}
                                        >
                                            <span className="min-w-0 flex-1 font-medium wrap-anywhere">
                                                {child.name}
                                            </span>
                                            <Money>{money(childTotal(child.localId), ledger.currency)}</Money>
                                        </Link>
                                    ))}
                                    <div className="border-app-rule text-app-muted text-app-label flex min-h-11 items-center justify-between gap-3 border-t py-2.5">
                                        <span className="min-w-0">{copy.notInSub}</span>
                                        <Money muted>{money(unfiled, ledger.currency)}</Money>
                                    </div>
                                </>
                            )}
                        </SettingsSection>
                    ) : null}
                </div>
                <SettingsSection
                    action={
                        <Button
                            className="text-app-ink max-sm:h-11"
                            render={<Link search={{ category: category.localId }} to="/transactions" />}
                            size="sm"
                            variant="ghost"
                        >
                            {copy.viewAll}
                        </Button>
                    }
                    title={copy.entries}
                >
                    {shown.length === 0 ? (
                        <Empty
                            action={
                                <Button
                                    className="max-sm:h-11"
                                    onClick={() => setKey(shiftPeriodKey(key, -1))}
                                    size="sm"
                                    type="button"
                                    variant="outline"
                                >
                                    {copy.previousMonth}
                                </Button>
                            }
                            kind="list"
                            title={copy.noEntries}
                        />
                    ) : (
                        <Table aria-label={copy.entries.value} className="max-sm:table-fixed">
                            <TableHeader>
                                <TableRow className="hover:bg-transparent">
                                    <TableHead className="ps-0">{copy.merchant}</TableHead>
                                    <TableHead className="max-sm:hidden">{copy.account}</TableHead>
                                    <TableHead className="max-sm:hidden">{copy.date}</TableHead>
                                    <TableHead align="end" className="pe-0">
                                        {copy.amount}
                                    </TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {shown.map((row) => (
                                    <TableRow key={row.key}>
                                        <TableCell className="max-w-64 py-2 ps-0">
                                            <span className="flex min-w-0 flex-col items-start gap-0.5">
                                                {row.installment ? (
                                                    <Link
                                                        className="min-w-0 font-medium wrap-anywhere hover:underline"
                                                        params={{ planId: row.installment.planId }}
                                                        to="/installments/$planId"
                                                    >
                                                        {row.note.trim() || category.name}
                                                    </Link>
                                                ) : (
                                                    <span className="min-w-0 font-medium wrap-anywhere">
                                                        {row.note.trim() || category.name}
                                                    </span>
                                                )}
                                                {row.installment ? (
                                                    <span className="text-app-caption text-app-muted wrap-anywhere">
                                                        {installmentLabel(row.installment)}
                                                    </span>
                                                ) : null}
                                                {row.categoryId && row.categoryId !== category.localId ? (
                                                    <span className="text-app-muted text-app-caption min-w-0 wrap-anywhere">
                                                        {names.get(row.categoryId)?.name}
                                                    </span>
                                                ) : null}
                                                <span className="text-app-caption text-app-muted wrap-anywhere sm:hidden">
                                                    {row.accountId ? ledger.accounts.get(row.accountId)?.name : null}
                                                    <span className="block">{date.day(row.day)}</span>
                                                </span>
                                            </span>
                                        </TableCell>
                                        <TableCell className="text-app-muted wrap-anywhere max-sm:hidden">
                                            {row.accountId ? ledger.accounts.get(row.accountId)?.name : null}
                                        </TableCell>
                                        <TableCell className={`${CELL} text-app-muted max-sm:hidden`}>
                                            {date.day(row.day)}
                                        </TableCell>
                                        <TableCell align="end" className={`${CELL} pe-0`}>
                                            <span className="text-app-body">
                                                <Money>{amountOf(row)}</Money>
                                            </span>
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    )}
                </SettingsSection>
            </Tray>
            <CategoryEditor onClose={() => setEditorOpen(false)} open={editorOpen} target={editing} />
        </>
    );
}
