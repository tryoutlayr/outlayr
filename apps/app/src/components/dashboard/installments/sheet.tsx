import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useEventListener } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { useViewport } from "@/lib/viewport";

import { ChangingMoney } from "../changing-money";
import { useInstallmentFlows } from "./flow-context";
import type { PlanView } from "./model";
import { PlanMenu, usePlanTerms } from "./parts";
import { FactRow, finalDayOf, ScheduleList } from "./plan-parts";
import { PlanTrackView } from "./tracks";

function usePanelKeys(active: boolean, onStep: ((by: 1 | -1) => void) | null) {
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event) => {
            if (
                !active ||
                onStep === null ||
                event.defaultPrevented ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey
            ) {
                return;
            }
            const { target, key } = event;
            if (
                target instanceof Element &&
                (target.closest("input, textarea, select, [contenteditable=true], [role=menu]") !== null ||
                    document.querySelector("[role=menu]") !== null)
            ) {
                return;
            }
            const direction = key.toLowerCase();
            if (direction !== "j" && direction !== "k") {
                return;
            }
            event.preventDefault();
            onStep(direction === "j" ? 1 : -1);
        }
    );
}

function PanelHeader({ onClose, phone, view }: { onClose: () => void; phone: boolean; view: PlanView }) {
    const { ui } = useIntlayer("dashboard-installments");
    return (
        <div className="border-app-rule flex min-h-13 shrink-0 items-center justify-between gap-2 border-b px-5">
            <h2 className="text-app-title min-w-0 truncate font-semibold">{view.name}</h2>
            <span className="flex shrink-0 items-center gap-0.5">
                {phone ? null : <PlanMenu className="-me-1" view={view} />}
                <Button
                    aria-label={ui.close.value}
                    className="text-muted-foreground size-7 max-sm:size-9"
                    onClick={onClose}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={Cancel01Icon} size={17} />
                </Button>
            </span>
        </div>
    );
}

function PanelBody({ view }: { view: PlanView }) {
    const { columns, detail, kpi, ui } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const terms = usePlanTerms();
    const partial = view.rows.find((row) => row.status === "partial");
    const last = finalDayOf(view);
    const leftText =
        ui.indexOf({ index: view.paidCount, count: view.count }).value +
        (partial ? ` · ${ui.partialAmount({ amount: format(partial.covered, view.currency) }).value}` : "");
    return (
        <div className="app-ins-step min-h-0 flex-auto overflow-y-auto overscroll-contain px-5 pt-3 pb-4" key={view.id}>
            <div className="flex min-w-0 items-baseline justify-between gap-3">
                <span className="text-app-label min-w-0 truncate font-semibold">{view.account.name}</span>
                <span className="dash-figure text-app-label shrink-0">{terms(view)}</span>
            </div>
            <PlanTrackView className="mt-2.5" view={view} />
            <div className="text-muted-foreground text-app-caption mt-1.5 flex items-baseline justify-between gap-3">
                <span className="dash-figure min-w-0">{leftText}</span>
                <span className="dash-figure shrink-0">
                    {ui.paidPartial({ amount: format(view.paid, view.currency) })}
                </span>
            </div>
            <dl className="mt-3 flex flex-col">
                <FactRow label={kpi.leftToPay}>
                    <span className="dash-figure">
                        <ChangingMoney align="end" currency={view.currency} value={view.left} />
                    </span>
                </FactRow>
            </dl>
            <div className="mt-4 flex min-w-0 items-baseline justify-between gap-3 border-b pb-2.5">
                <h3 className="text-app-title font-semibold">{detail.schedule}</h3>
                <span className="text-muted-foreground text-app-caption">{columns.leftAfter}</span>
            </div>
            <ScheduleList variant="sheet" view={view} />
            <dl className="border-app-rule mt-4 flex flex-col border-t">
                <FactRow label={detail.finalPayment}>
                    <span className="dash-figure">{last ? date.full(last) : "–"}</span>
                </FactRow>
            </dl>
        </div>
    );
}

function PanelFooter({ view }: { view: PlanView }) {
    const { open } = useInstallmentFlows();
    const { menu, pay } = useIntlayer("dashboard-installments");
    const { money: format } = useDisplayFormat();
    const { next } = view;
    return (
        <div className="border-app-rule flex shrink-0 flex-col gap-3 border-t px-5 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
            <div className="flex flex-wrap items-center gap-2 [&>a]:flex-1 [&>button]:flex-1">
                <Button
                    render={
                        <Link
                            params={{ planId: view.id }}
                            preload="render"
                            to="/installments/$planId"
                            viewTransition={viewTransition("push-left")}
                        />
                    }
                    variant="outline"
                >
                    {menu.open}
                </Button>
                {next && view.left > next.remaining ? (
                    <Button onClick={() => open({ kind: "payAll", planId: view.id })} variant="outline">
                        {menu.payAll({ amount: format(view.left, view.currency) })}
                    </Button>
                ) : null}
            </div>
            {next ? (
                <Button
                    className="h-11 w-full"
                    onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
                    type="button"
                    variant="default"
                >
                    {pay.submit({ amount: format(next.remaining, view.currency) })}
                </Button>
            ) : null}
        </div>
    );
}

export function PlanPanel({
    docked,
    onClose,
    onStep,
    openerOf,
    view,
}: {
    docked: boolean;
    onClose: () => void;
    onStep: ((by: 1 | -1) => void) | null;
    openerOf: (id: string) => HTMLElement | null;
    view: PlanView | null;
}) {
    const phone = useViewport({ below: 48 });
    const [exiting, setExiting] = useState(view);
    const shown = view ?? exiting;
    if (view !== null && view !== exiting) {
        setExiting(view);
    }
    usePanelKeys(view !== null, onStep);
    if (shown === null) {
        return null;
    }
    if (phone) {
        return (
            <Drawer
                onOpenChange={(next) => (next ? undefined : onClose())}
                open={view !== null}
                // This drawer travels on the slower sheet curve, as its phone sheet always has.
                physics={{ response: 0.28 }}
                showSwipeHandle
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-group text-app-ink rounded-t-app-2xl data-[side=bottom]:rounded-t-app-2xl max-h-[94dvh] gap-0 data-[side=bottom]:border-t-0"
                    finalFocus={() => openerOf(shown.id)}
                >
                    <DrawerTitle className="sr-only">{shown.name}</DrawerTitle>
                    <PanelHeader onClose={onClose} phone={phone} view={shown} />
                    <PanelBody view={shown} />
                    <PanelFooter view={shown} />
                </DrawerContent>
            </Drawer>
        );
    }
    return (
        <Sheet onOpenChange={(next) => (next ? undefined : onClose())} open={view !== null}>
            <SheetContent
                className="app-ins-sheet app-shell ph-no-capture bg-app-group text-app-ink border-app-rule rounded-app-xl inset-y-3! right-3! h-auto! w-[min(384px,calc(100vw-1.5rem))] max-w-none gap-0 p-0 shadow-(--shadow-app-sheet)"
                finalFocus={() => openerOf(shown.id)}
                initialFocus={docked ? "content" : "auto"}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.name}</SheetTitle>
                <PanelHeader onClose={onClose} phone={phone} view={shown} />
                <PanelBody view={shown} />
                <PanelFooter view={shown} />
            </SheetContent>
        </Sheet>
    );
}
