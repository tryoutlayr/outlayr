import { Cancel01Icon } from "@hugeicons/core-free-icons";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import type { ReactNode, Ref } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent, DrawerTitle } from "@/components/ui/drawer";
import { flowMotionFrom, markMotion } from "@/components/ui/flow-motion";
import { cn } from "@/lib/utils";

export type RailStepState = "current" | "done" | "upcoming";

export interface RailStep {
    label: string;
    state: RailStepState;
}

type RailTone = "danger" | "default" | "income" | "muted" | "spend";

export interface RailFact {
    label: ReactNode;
    tone?: RailTone;
    value: ReactNode;
}

interface RailBalanceLine {
    label?: ReactNode;
    tone?: RailTone;
    value: ReactNode;
}

export interface RailBalance {
    account: ReactNode;
    after: ReactNode;
    afterLabel?: ReactNode;
    before?: RailBalanceLine;
    net?: RailBalanceLine;
}

export interface RailProps {
    balance?: RailBalance;
    details?: ReactNode;
    facts?: readonly RailFact[];
    file: {
        mark: ReactNode;
        meta: ReactNode;
        name: ReactNode;
    };
    footer?: ReactNode;
    steps: readonly RailStep[];
    /** Phone summary row; defaults to the file identity. */
    summary?: {
        meta: ReactNode;
        name: ReactNode;
    };
}

const TONE: Record<RailTone, string> = {
    danger: "text-app-danger-text",
    default: "text-app-ink",
    income: "text-app-income",
    muted: "text-muted-foreground",
    spend: "text-app-danger-text",
};

function indexLabel(index: number) {
    return String(index + 1).padStart(2, "0");
}

function FactLine({ label, tone = "default", value }: RailFact) {
    return (
        <div className="border-app-rule text-app-body flex min-h-[46px] items-center gap-3 border-b px-3">
            <span className="text-muted-foreground min-w-0 flex-1 wrap-anywhere">{label}</span>
            <span className={cn("dash-figure flex-none text-end whitespace-nowrap", TONE[tone])}>{value}</span>
        </div>
    );
}

function BalanceLine({ entry, fallback }: { entry?: RailBalanceLine; fallback: string }) {
    if (entry === undefined) {
        return null;
    }
    return <FactLine label={entry.label ?? fallback} tone={entry.tone} value={entry.value} />;
}

function BalanceBlock({ balance }: { balance: RailBalance }) {
    const copy = useIntlayer("dashboard-import-app").rail;
    return (
        <div className="min-w-0" data-flow-key="balance">
            <b className="text-app-body block font-medium wrap-anywhere">{balance.account}</b>
            <div className="mt-2">
                <BalanceLine entry={balance.before} fallback={copy.before.value} />
                <BalanceLine entry={balance.net} fallback={copy.netChange.value} />
            </div>
            <div className="border-app-rule mt-3 flex items-center justify-between gap-3 border-t pt-3">
                <span className="text-muted-foreground text-app-label">{balance.afterLabel ?? copy.afterImport}</span>
                <code className="dash-figure text-app-heading leading-6 font-medium">{balance.after}</code>
            </div>
        </div>
    );
}

const railMark = markMotion("import-rail");
const railMotion = flowMotionFrom("import-rail");
const summaryMotion = flowMotionFrom("import-summary");

function RailSteps({ steps }: { steps: readonly RailStep[] }) {
    return (
        <div className="relative isolate min-w-0" data-flow-key="steps" ref={railMark}>
            <span
                aria-hidden
                className="bg-app-hover rounded-app-sm pointer-events-none absolute inset-x-0 top-0 -z-1 shadow-[inset_0_0_0_1px_var(--color-app-tint)]"
                data-flow-mark
                hidden
            />
            <ol className="min-w-0">
                {steps.map((step, index) => {
                    const current = step.state === "current";
                    const tone = current || step.state === "done" ? "text-app-ink" : "text-muted-foreground";
                    return (
                        <li key={`${index}-${step.label}`}>
                            <div
                                aria-current={current ? "step" : undefined}
                                className={cn(
                                    "rounded-app-sm text-app-body flex min-h-11 items-center gap-3 px-3 leading-[1.4]",
                                    tone,
                                    !current && "border-app-rule border-b"
                                )}
                            >
                                <span className="text-app-caption flex w-[18px] flex-none items-center font-mono">
                                    {step.state === "done" ? (
                                        <Glyph icon={Tick02Icon} size={16} strokeWidth={2} />
                                    ) : (
                                        indexLabel(index)
                                    )}
                                </span>
                                <b className="min-w-0 flex-1 font-medium wrap-anywhere">{step.label}</b>
                                {current ? (
                                    <span
                                        aria-hidden
                                        className="bg-primary size-[7px] flex-none rounded-full motion-safe:animate-[app-dissolve-in_160ms_var(--ease-app-dissolve)_both]"
                                    />
                                ) : null}
                            </div>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

function RailBody({ balance, details, facts, file, footer, ref, steps }: RailProps & { ref?: Ref<HTMLDivElement> }) {
    const showFacts = facts !== undefined && facts.length > 0;
    return (
        <div className="text-app-body grid min-w-0 gap-6 leading-[1.5]" ref={ref}>
            <div className="flex min-h-[52px] items-center gap-3" data-flow-key="file">
                <span className="flex-none">{file.mark}</span>
                <div className="min-w-0">
                    <b className="block font-medium wrap-anywhere">{file.name}</b>
                    <small className="text-muted-foreground text-app-caption block wrap-anywhere">{file.meta}</small>
                </div>
            </div>
            <RailSteps steps={steps} />
            {balance ? <BalanceBlock balance={balance} /> : null}
            {showFacts ? (
                <div className="min-w-0">
                    {facts.map((fact, index) => (
                        <FactLine key={index} {...fact} />
                    ))}
                </div>
            ) : null}
            {details}
            {footer}
        </div>
    );
}

/**
 * The persistent import rail. It sits beside the page on wide containers and folds into a
 * summary button over a bottom Drawer on phones. CSV/PDF pages pass their own steps, facts
 * and optional before/net/after balance block.
 */
export function Rail(props: RailProps) {
    const { bar, rail: copy } = useIntlayer("dashboard-import-app");
    const [open, setOpen] = useState(false);
    const summaryName = props.summary?.name ?? props.file.name;
    const summaryMeta = props.summary?.meta ?? props.file.meta;
    return (
        <>
            <div className="border-app-rule min-w-0 border-b @min-[56rem]:hidden" ref={summaryMotion}>
                <button
                    data-flow-group
                    className="focus-visible:ring-app-tint/30 rounded-app-sm flex min-h-[60px] w-full items-center gap-3 px-1 py-3 text-start outline-none focus-visible:ring-2"
                    onClick={() => setOpen(true)}
                    type="button"
                >
                    <span className="flex-none" data-flow-key="mark">
                        {props.file.mark}
                    </span>
                    <span className="min-w-0 flex-1">
                        <b className="text-app-body block leading-5 font-medium wrap-anywhere">{summaryName}</b>
                        <small className="text-muted-foreground text-app-caption block leading-4 wrap-anywhere">
                            {summaryMeta}
                        </small>
                    </span>
                    <span className="text-app-label flex-none font-medium" data-flow-key="open">
                        {copy.summary}
                    </span>
                </button>
            </div>
            <aside className="border-app-rule hidden w-[296px] flex-none border-e pe-6 @min-[56rem]:block">
                <RailBody {...props} ref={railMotion} />
            </aside>
            <Drawer onOpenChange={setOpen} open={open} showSwipeHandle swipeDirection="down">
                <DrawerContent className="app-shell bg-app-group text-app-ink border-app-rule rounded-t-app-2xl max-h-[90dvh]">
                    <div className="flex shrink-0 items-center gap-2 px-5 pt-2">
                        <DrawerTitle className="text-app-title text-app-ink min-w-0 flex-1 leading-5 font-semibold">
                            {copy.fileSummary}
                        </DrawerTitle>
                        <Button
                            aria-label={bar.close.value}
                            className="size-11 flex-none"
                            onClick={() => setOpen(false)}
                            size="icon"
                            type="button"
                            variant="ghost"
                        >
                            <HugeiconsIcon icon={Cancel01Icon} size={18} strokeWidth={2} />
                        </Button>
                    </div>
                    <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-3 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                        <RailBody {...props} />
                    </div>
                </DrawerContent>
            </Drawer>
        </>
    );
}
