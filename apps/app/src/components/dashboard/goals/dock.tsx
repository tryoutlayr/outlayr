import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Sheet } from "panelui-web/sheet";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat, useMonthYear } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { SheetContent } from "@/components/ui/sheet-content";
import { useNumberLocale } from "@/lib/exchange-locale";
import { viewTransition } from "@/lib/motion";
import { wholePercentFormat } from "@/lib/percent-format";

import { HistoryBars, useMonthNames } from "../budgets/parts";
import { useWide } from "../insights/use-wide";
import { PanelAside } from "../panel-aside";
import { PanelBar, useDockOpening, useDockedKeys } from "../recurring/dock";
import { GoalChartPlot } from "./chart";
import { useGoalFlows } from "./flow-context";
import { standingOf } from "./model";
import type { GoalView } from "./model";
import { GoalBar, GoalMenu, GoalTile, PaceBadge, ReachedBadge, useGoalMoney } from "./parts";
import { Pace, Section, useGoalDetail } from "./shared";
import type { GoalDetailData } from "./shared";

const PANEL_CHART = 350 / 140;
const RECENT_ROWS = 5;
const INCOME = "var(--color-app-income)";

function PanelBody({
    children,
    frame,
    opening,
    step,
}: {
    children: ReactNode;
    frame: "docked" | "sheet";
    opening: boolean;
    step?: "next" | "prev";
}) {
    let motion = "";
    if (step) {
        motion = "app-step-in";
    } else if (opening) {
        motion = "app-rise-in";
    }
    if (frame === "docked") {
        return (
            <div className={`min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-2 ${motion}`} data-step={step}>
                {children}
            </div>
        );
    }
    return (
        <Sheet.Body className={`w-full min-w-0! pt-4 pb-6 ${motion}`} data-step={step}>
            {children}
        </Sheet.Body>
    );
}

function Head({ note, view }: { note: ReactNode; view: GoalView }) {
    return (
        <div className="flex min-w-0 items-center gap-2.5">
            <GoalTile reached={view.progress.reached} />
            <div className="min-w-0">
                <b className="text-app-title block font-semibold wrap-anywhere">{view.name}</b>
                <small className="text-muted-foreground text-app-caption block truncate">{note}</small>
            </div>
        </div>
    );
}

function Contributions({ detail, view }: { detail: GoalDetailData; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const format = useGoalMoney();
    const date = useDateFormat();
    const { rows } = detail;
    return (
        <Section
            right={
                rows.length === 0
                    ? null
                    : copy.panel.contributionsOf({
                          shown: String(Math.min(RECENT_ROWS, rows.length)),
                          total: String(rows.length),
                      })
            }
            title={copy.contributions.title}
        >
            {rows.length === 0 ? (
                <p className="text-muted-foreground text-app-label py-2">
                    {copy.contributions.none({ date: date.full(view.startDay) })}
                </p>
            ) : (
                rows.slice(0, RECENT_ROWS).map((row) => (
                    <div className="flex items-center gap-2.5 border-b py-2 last:border-0" key={row.id}>
                        <div className="min-w-0 flex-1">
                            <b className="text-app-label block font-medium wrap-anywhere whitespace-normal">
                                {row.from}
                            </b>
                            <small className="text-muted-foreground text-app-caption block truncate">
                                {date.day(row.day)}
                            </small>
                        </div>
                        <span className="dash-figure text-app-income text-app-label shrink-0">
                            {format(row.added, view.account.currency, "always")}
                        </span>
                    </div>
                ))
            )}
        </Section>
    );
}

function GoalBody({
    detail,
    frame,
    opening,
    step,
    view,
}: {
    detail: GoalDetailData;
    frame: "docked" | "sheet";
    opening: boolean;
    step?: "next" | "prev";
    view: GoalView;
}) {
    const copy = useIntlayer("dashboard-goals");
    const { ledger } = useDashboard();
    const format = useGoalMoney();
    const percent = wholePercentFormat(useNumberLocale());
    const monthYear = useMonthYear();
    const names = useMonthNames();
    const { reached } = view.progress;
    const expected = view.progress.standing?.expected;
    const even = expected !== undefined && view.target > 0 ? expected / view.target : null;
    const pacePercent = even === null ? null : percent(even);
    const { plan } = detail;
    const current = plan?.scenarios[0] ?? null;
    const atRate =
        plan !== null && current !== null && current.finishDay !== null && plan.average > 0
            ? copy.panel.atRate({
                  amount: format(plan.average, ledger.currency),
                  month: monthYear(current.finishDay),
              })
            : null;
    const note = view.targetDay
        ? `${view.account.name}, ${copy.detail.byMonth({ month: monthYear(view.targetDay) }).value}`
        : view.account.name;
    const bars = detail.added.map((month) => ({
        key: month.month,
        label: names.short(month.month).slice(0, 1),
        spent: month.added,
    }));
    const sameCurrency = view.account.currency === ledger.currency;
    const toGo = view.savedCurrency === view.targetCurrency ? view.progress.remaining : null;
    let toGoNote: ReactNode = "–";
    if (toGo !== null) {
        toGoNote = copy.panel.toGo({ amount: format(toGo, view.savedCurrency) });
    }
    return (
        <PanelBody frame={frame} opening={opening} step={step}>
            <Head note={note} view={view} />
            <p className="mt-3 flex flex-wrap items-baseline gap-1.5">
                <span className="dash-figure text-app-figure font-semibold">
                    {format(view.saved, view.savedCurrency)}
                </span>
                <span className="text-muted-foreground text-app-label">
                    {copy.detail.ofTarget({ amount: format(view.target, view.targetCurrency) })}
                </span>
            </p>
            <p className="mt-1 flex flex-wrap items-center gap-2">
                {reached ? <ReachedBadge /> : <PaceBadge standing={standingOf(view)} />}
                <span className="text-muted-foreground text-app-caption">
                    {plan === null
                        ? toGoNote
                        : copy.panel.toGoNeeds({
                              amount: format(view.progress.remaining, ledger.currency),
                              monthly: format(plan.needed, ledger.currency),
                          })}
                </span>
            </p>
            <Section title={copy.chart.progress}>
                {view.comparable ? (
                    <GoalBar tone="income" even={even} reached={reached} value={view.progress.fraction} />
                ) : null}
                <div className="text-muted-foreground text-app-caption mt-2 flex flex-wrap gap-x-4 gap-y-1">
                    {view.comparable ? (
                        <span>
                            {copy.columns.saved}{" "}
                            <b className="dash-figure text-foreground font-medium">{percent(view.progress.fraction)}</b>
                        </span>
                    ) : null}
                    {pacePercent === null ? null : (
                        <span>
                            {copy.chart.pace} <b className="dash-figure text-foreground font-medium">{pacePercent}</b>
                        </span>
                    )}
                    <span>
                        {copy.panel.started}{" "}
                        <b className="dash-figure text-foreground font-medium">{monthYear(view.startDay)}</b>
                    </span>
                </div>
            </Section>
            {detail.chart === null ? (
                <Section title={copy.panel.savedOverTime}>
                    <p className="text-muted-foreground text-app-label py-2">{copy.chart.noRate}</p>
                </Section>
            ) : (
                <Section right={atRate} title={copy.panel.savedOverTime}>
                    <GoalChartPlot chart={detail.chart} ratio={PANEL_CHART} view={view} />
                </Section>
            )}
            <Contributions detail={detail} view={view} />
            {plan === null ? null : <Pace plan={plan} />}
            <Section
                right={
                    plan === null
                        ? null
                        : copy.panel.avgNeeds({
                              average: format(plan.average, ledger.currency),
                              needed: format(plan.needed, ledger.currency),
                          })
                }
                title={copy.panel.addedMonth}
            >
                <HistoryBars
                    animate
                    bars={bars}
                    color={INCOME}
                    height={84}
                    limit={sameCurrency ? (plan?.needed ?? null) : null}
                    limitLine
                    selected={bars.length - 1}
                />
            </Section>
        </PanelBody>
    );
}

function GoalFoot({ frame, view }: { frame: "docked" | "sheet"; view: GoalView }) {
    const copy = useIntlayer("dashboard-goals");
    const { open } = useGoalFlows();
    const sheet = frame === "sheet";
    return (
        <div className="flex shrink-0 flex-wrap items-center gap-2 border-t px-5 py-3">
            {view.progress.reached ? null : (
                <Button
                    className={sheet ? "w-full" : undefined}
                    onClick={() => open({ goalId: view.id, kind: "add" })}
                    size={sheet ? undefined : "sm"}
                >
                    <Glyph icon={Add01Icon} size={15} />
                    {copy.menu.addMoney}
                </Button>
            )}
            <Button onClick={() => open({ goalId: view.id, kind: "edit" })} size="sm" variant="outline">
                <Glyph icon={PencilEdit01Icon} className="text-muted-foreground" size={15} />
                {copy.menu.edit}
            </Button>
            <span className="ms-auto flex items-center gap-1">
                <Button
                    nativeButton={false}
                    render={
                        <Link
                            params={{ goalId: view.id }}
                            to="/goals/$goalId"
                            viewTransition={viewTransition("push-left")}
                        />
                    }
                    size="sm"
                    variant="outline"
                >
                    <Glyph icon={ArrowUpRight01Icon} className="text-muted-foreground" size={15} />
                    {copy.panel.fullPage}
                </Button>
                <GoalMenu view={view} />
            </span>
        </div>
    );
}

export function GoalPanel({
    docked,
    onClose,
    onStep,
    openerOf,
    position,
    row,
    step,
}: {
    docked: boolean;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    /** The row that opened the panel, or the list itself, for the sheet to hand focus back to. */
    openerOf: (id: string) => HTMLElement | null;
    position: ReactNode;
    row: GoalView | null;
    step?: "next" | "prev";
}) {
    const wide = useWide();
    const animate = useDockOpening(row?.id ?? null);
    const surface = useRef<HTMLElement>(null);
    useDockedKeys({ active: docked && row !== null, onClose, onStep, surface });
    // The sheet slides out after the row clears, and it should carry the row with it.
    const [shown, setShown] = useState(row);
    if (row !== null && row !== shown) {
        setShown(row);
    }
    const detail = useGoalDetail(shown);
    if ((docked && row === null) || shown === null || detail === null) {
        return null;
    }
    const body = (
        <GoalBody
            detail={detail}
            frame={docked ? "docked" : "sheet"}
            key={shown.id}
            opening={animate}
            step={step}
            view={shown}
        />
    );
    if (docked) {
        return (
            <PanelAside animate={animate} slotRef={surface}>
                <PanelBar docked onClose={onClose} onStep={onStep} position={position} title={shown.name} />
                {body}
                <GoalFoot frame="docked" view={shown} />
            </PanelAside>
        );
    }
    return (
        <Sheet
            onOpenChange={(open) => (open ? undefined : onClose())}
            open={row !== null}
            side={wide ? "right" : "bottom"}
        >
            <SheetContent
                className={wide ? "sm:w-[min(24rem,calc(100vw-2*var(--sheet-gap)))]" : undefined}
                finalFocus={() => openerOf(shown.id)}
                showClose={false}
                showGrabber={false}
                size={wide ? "auto" : "full"}
            >
                <PanelBar docked={false} onClose={onClose} onStep={onStep} position={position} title={shown.name} />
                {body}
                <GoalFoot frame="sheet" view={shown} />
            </SheetContent>
        </Sheet>
    );
}
