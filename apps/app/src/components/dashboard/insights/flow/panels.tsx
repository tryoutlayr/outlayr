import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";

import { useInsightsFormat } from "../format";
import { SectionHeader } from "../shell/parts";
import { HistoryLine } from "./history";
import type { CategoryHistory, Drill, RunningNet } from "./model";

const HEAD = "text-muted-foreground text-app-label h-9 px-0 font-normal whitespace-nowrap";
const CELL = "border-app-rule text-app-label h-12 px-0 whitespace-nowrap";
const NUMBER = "dash-figure font-medium tabular-nums";

function Table({ children }: { children: ReactNode }) {
    return <table className="w-full border-collapse">{children}</table>;
}

export interface BetweenPanelProps {
    flow: RunningNet;
    formatAmount: (value: number) => string;
    formatRange: (from: string, to: string) => string;
    formatSigned: (value: number) => string;
    incomeTracking: boolean;
    periodLabel: string;
}

/** Period totals split between deposits, or by day, or weekly when income is off. */
export function BetweenPanel({
    flow,
    formatAmount,
    formatRange,
    formatSigned,
    incomeTracking,
    periodLabel,
}: BetweenPanelProps) {
    const copy = useIntlayer("dashboard-insights-flow").between;
    const [byDay, setByDay] = useState(false);
    if (!incomeTracking) {
        return (
            <section className="min-w-0">
                <SectionHeader title={copy.weekly} />
                <Table>
                    <thead>
                        <tr>
                            <th className={`${HEAD} text-left`}>{copy.dates}</th>
                            <th className={`${HEAD} text-right`}>{copy.spent}</th>
                            <th className={`${HEAD} text-right`}>{copy.toDate}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {flow.weeks.map((week) => (
                            <tr className="border-app-rule border-t" key={week.from}>
                                <td className={CELL}>{formatRange(week.from, week.to)}</td>
                                <td className={`${CELL} ${NUMBER} text-right`}>{formatAmount(week.spent)}</td>
                                <td className={`${CELL} ${NUMBER} text-right`}>{formatAmount(week.toDate)}</td>
                            </tr>
                        ))}
                    </tbody>
                </Table>
            </section>
        );
    }
    const sourceNames = [
        ...new Set(
            flow.deposits.flatMap((group) => group.sources.map((source) => source.name)).filter((name) => name !== "")
        ),
    ];
    const showSource = sourceNames.length > 1;
    const incomeHeader = sourceNames.length === 1 ? (sourceNames[0] ?? copy.income.value) : copy.income.value;
    const title = flow.salary ? copy.paydays : copy.deposits;
    const combined = flow.depositCount > flow.deposits.length;
    const action =
        byDay || !combined ? (
            <Button
                className="text-app-label h-7 px-2 font-normal"
                onClick={() => setByDay((value) => !value)}
                size="sm"
                type="button"
                variant="ghost"
            >
                {byDay ? copy.viewPaydays : copy.viewDays}
            </Button>
        ) : (
            <span className="text-muted-foreground text-app-label font-normal">{copy.combined}</span>
        );
    const dayRows = flow.days.filter((day) => day.entries.length > 0 || day.income !== 0);
    return (
        <section className="min-w-0">
            <SectionHeader action={action} title={title} />
            <Table>
                <thead>
                    <tr>
                        <th className={`${HEAD} text-left`}>{copy.dates}</th>
                        {showSource ? (
                            <th className={`${HEAD} hidden text-left @[560px]:table-cell`}>{copy.source}</th>
                        ) : null}
                        <th className={`${HEAD} hidden text-right @[560px]:table-cell`}>{incomeHeader}</th>
                        <th className={`${HEAD} text-right`}>{copy.spent}</th>
                        <th className={`${HEAD} text-right`}>{copy.net}</th>
                    </tr>
                </thead>
                <tbody>
                    {byDay
                        ? dayRows.map((day) => (
                              <tr className="border-app-rule border-t" key={day.day}>
                                  <td className={CELL}>{formatRange(day.day, day.day)}</td>
                                  {showSource ? (
                                      <td className={`${CELL} hidden truncate @[560px]:table-cell`}>
                                          {(day.deposit?.sources ?? []).map((source) => source.name).join(" + ")}
                                      </td>
                                  ) : null}
                                  <td className={`${CELL} ${NUMBER} hidden text-right @[560px]:table-cell`}>
                                      {formatAmount(day.income)}
                                  </td>
                                  <td className={`${CELL} ${NUMBER} text-right`}>{formatAmount(day.spent)}</td>
                                  <td className={`${CELL} ${NUMBER} text-right`}>
                                      {formatSigned(day.income - day.spent)}
                                  </td>
                              </tr>
                          ))
                        : flow.payWindows.map((window, index) => (
                              <tr className="border-app-rule border-t" key={`${window.from}-${index}`}>
                                  <td className={CELL}>{formatRange(window.from, window.to)}</td>
                                  {showSource ? (
                                      <td className={`${CELL} hidden truncate @[560px]:table-cell`}>
                                          {window.deposit === null
                                              ? copy.beforeIncome.value
                                              : window.sources.join(" + ")}
                                      </td>
                                  ) : null}
                                  <td className={`${CELL} ${NUMBER} hidden text-right @[560px]:table-cell`}>
                                      {formatAmount(window.income)}
                                  </td>
                                  <td className={`${CELL} ${NUMBER} text-right`}>{formatAmount(window.spent)}</td>
                                  <td className={`${CELL} ${NUMBER} text-right`}>{formatSigned(window.net)}</td>
                              </tr>
                          ))}
                </tbody>
                {!byDay && flow.kept < 0 && flow.payWindows.length > 1 ? (
                    <tfoot>
                        <tr className="border-app-rule border-t">
                            <td className={`${CELL} font-medium`}>{periodLabel}</td>
                            {showSource ? (
                                <td className={`${CELL} hidden @[560px]:table-cell`} aria-hidden="true">
                                    &nbsp;
                                </td>
                            ) : null}
                            <td className={`${CELL} ${NUMBER} hidden text-right @[560px]:table-cell`}>
                                {formatAmount(flow.income)}
                            </td>
                            <td className={`${CELL} ${NUMBER} text-right`}>{formatAmount(flow.spent)}</td>
                            <td className={`${CELL} ${NUMBER} text-right`}>{formatSigned(flow.kept)}</td>
                        </tr>
                    </tfoot>
                ) : null}
            </Table>
        </section>
    );
}

export interface CategoryPanelProps {
    categoryId: string;
    color: string;
    drill: Drill;
    entriesLabel: (count: number) => string;
    onView: (categoryId: string) => void;
    title: string;
}

/** The focused category's top subcategories or merchants, and its monthly limit. */
export function CategoryPanel({ categoryId, color, drill, entriesLabel, onView, title }: CategoryPanelProps) {
    const copy = useIntlayer("dashboard-insights-flow");
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const hasSubs = drill.subcategories.some((row) => row.id !== categoryId);
    const rows = hasSubs
        ? drill.subcategories.slice(0, 3).map((row) => ({
              amount: row.amount,
              detail: row.merchant ?? "",
              id: row.id,
              name: row.name,
          }))
        : drill.merchants.slice(0, 3).map((merchant) => ({
              amount: merchant.amount,
              detail: entriesLabel(merchant.count),
              id: merchant.key || merchant.name,
              name: merchant.name,
          }));
    return (
        <section className="min-w-0">
            <SectionHeader
                action={
                    <Button
                        className="text-app-label h-7 px-2 font-normal"
                        data-flow-opener={categoryId}
                        onClick={() => onView(categoryId)}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.categoryPanel.viewEntries}
                    </Button>
                }
                title={
                    <span className="flex min-w-0 items-baseline gap-1">
                        <span className="truncate">{title}</span>
                        <span className="text-muted-foreground @[600px]:hidden"> · {fmt.amount(drill.spent)}</span>
                    </span>
                }
            />
            <ul className="m-0 list-none p-0">
                {rows.map((row, index) => (
                    <li
                        className="border-app-rule flex min-h-11 items-center gap-3 border-b last:border-b-0"
                        key={row.id}
                    >
                        <span className="flex min-w-0 flex-1 items-center gap-2">
                            <span
                                aria-hidden
                                className="size-2.5 shrink-0 rounded-full"
                                style={{
                                    background:
                                        index === 0
                                            ? color
                                            : `color-mix(in oklab, ${color} ${Math.max(58, 83 - index * 25)}%, var(--color-app-ink))`,
                                }}
                            />
                            <span className="text-app-label min-w-0 truncate font-medium">{row.name}</span>
                        </span>
                        {row.detail === "" ? null : (
                            <span className="text-muted-foreground text-app-label min-w-0 truncate">{row.detail}</span>
                        )}
                        <span className={`${NUMBER} text-app-label shrink-0 text-right`}>{fmt.amount(row.amount)}</span>
                    </li>
                ))}
                {drill.budget === null ? null : (
                    <li className="border-app-rule flex min-h-11 items-center justify-between gap-3 border-b last:border-b-0">
                        <span className="text-app-label">{copy.categoryPanel.monthlyLimit}</span>
                        <span className={`${NUMBER} text-app-label text-right`}>
                            {fmt.amount(drill.budget.effectiveLimit)}
                        </span>
                    </li>
                )}
            </ul>
        </section>
    );
}

export interface HistoryPanelProps {
    color: string;
    history: CategoryHistory;
    note: string;
    title: string;
}

/** The focused category's last five months as a single line. */
export function HistoryPanel({ color, history, note, title }: HistoryPanelProps) {
    const { ledger } = useDashboard();
    const fmt = useInsightsFormat(ledger);
    const points = history.months.map((period, index) => ({
        label: fmt.spanTick(period),
        value: history.values[index] ?? 0,
    }));
    return (
        <section className="min-w-0">
            <SectionHeader
                action={<span className="text-muted-foreground text-app-label font-normal">{note}</span>}
                title={title}
            />
            <HistoryLine color={color} formatAmount={fmt.amount} label={title} points={points} />
        </section>
    );
}
