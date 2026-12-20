import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { Link } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { Button } from "@/components/ui/button";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { useInstallmentFlows } from "./flow-context";
import { InstallmentFlowsProvider } from "./installment-flows";
import { planById, planViews } from "./model";
import type { PlanView } from "./model";
import { DetailMenu } from "./parts";
import {
    KpiBand,
    PaymentHistory,
    PurchaseFacts,
    ScheduleList,
    SectionHead,
    TrackHero,
    usePlanKpis,
} from "./plan-parts";

function usePlan(planId: string) {
    const { ledger } = useDashboard();
    return planById(planViews(ledger), planId);
}

function DetailHeader({ view }: { view: PlanView }) {
    const { back, detail, menu } = useIntlayer("dashboard-installments");
    const { open } = useInstallmentFlows();
    const { money: format } = useDisplayFormat();
    const date = useDateFormat();
    const { next } = view;
    const finished = view.finished || !next;
    return (
        <div className="border-b">
            <PageBar
                leading={
                    <Button
                        aria-label={back.value}
                        className="text-muted-foreground -ms-2"
                        nativeButton={false}
                        render={
                            <Link
                                className="text-muted-foreground"
                                to="/installments"
                                viewTransition={viewTransition("push-left", { back: true })}
                            />
                        }
                        size="icon"
                        variant="ghost"
                    >
                        <Glyph icon={ArrowLeft01Icon} size={18} />
                    </Button>
                }
                title={view.name}
            >
                {finished ? (
                    <span className="dash-figure text-app-label max-sm:hidden">
                        {view.paidOff ? detail.paidOffOn({ date: date.day(view.paidOff) }) : detail.paid}
                    </span>
                ) : (
                    <>
                        {view.left > next.remaining ? (
                            <Button
                                className="@max-[39.99rem]:hidden"
                                onClick={() => open({ kind: "payAll", planId: view.id })}
                                variant="outline"
                            >
                                {menu.payAll({ amount: format(view.left, view.currency) })}
                            </Button>
                        ) : null}
                        <Button
                            onClick={() => open({ installmentId: next.id, kind: "pay", planId: view.id })}
                            type="button"
                            variant="default"
                        >
                            {menu.pay({ amount: format(next.remaining, view.currency) })}
                        </Button>
                    </>
                )}
                <DetailMenu view={view} />
            </PageBar>
        </div>
    );
}

function CountLabel({ view }: { view: PlanView }) {
    const { detail, ui } = useIntlayer("dashboard-installments");
    if (view.upfront) {
        return ui.installmentsUpfront({ count: view.count });
    }
    if (view.count === 1) {
        return detail.installmentsLeftOne;
    }
    return detail.installmentsLeft({ count: view.count });
}

function DetailContent({ view }: { view: PlanView }) {
    const { detail } = useIntlayer("dashboard-installments");
    const kpis = usePlanKpis(view);
    return (
        <main className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <DetailHeader view={view} />
            <KpiBand cells={kpis} />
            <TrackHero view={view} />
            <div className="grid min-w-0 gap-x-[30px] pb-8 @min-[52rem]:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                <div className="min-w-0">
                    <SectionHead right={<CountLabel view={view} />} title={detail.schedule} />
                    <ScheduleList view={view} />
                </div>
                <aside className="border-app-rule mt-6 flex min-w-0 flex-col border-t pt-6 @min-[52rem]:mt-0 @min-[52rem]:border-t-0 @min-[52rem]:border-l @min-[52rem]:pl-[30px]">
                    <PurchaseFacts view={view} />
                    <PaymentHistory view={view} />
                </aside>
            </div>
        </main>
    );
}

function DetailPage({ planId }: { planId: string }) {
    const { back, title, detail } = useIntlayer("dashboard-installments");
    const view = usePlan(planId);
    if (!view) {
        return (
            <main className="@container min-h-dvh min-w-0 px-4 pb-5 sm:px-6">
                <div className="border-b">
                    <PageBar
                        leading={
                            <Button
                                aria-label={back.value}
                                className="text-muted-foreground -ms-2"
                                nativeButton={false}
                                render={
                                    <Link
                                        to="/installments"
                                        viewTransition={viewTransition("push-left", { back: true })}
                                    />
                                }
                                size="icon"
                                variant="ghost"
                            >
                                <Glyph icon={ArrowLeft01Icon} size={18} />
                            </Button>
                        }
                        title={title}
                    />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 border-b py-5">
                    <p className="text-app-body font-medium">{detail.notFound}</p>
                    <Button
                        nativeButton={false}
                        render={
                            <Link to="/installments" viewTransition={viewTransition("push-left", { back: true })} />
                        }
                        variant="outline"
                    >
                        {back}
                    </Button>
                </div>
            </main>
        );
    }
    return <DetailContent view={view} />;
}

export function InstallmentDetail({ planId }: { planId: string }) {
    return (
        <InstallmentFlowsProvider>
            <DetailPage planId={planId} />
        </InstallmentFlowsProvider>
    );
}
