import { useTimers } from "@outlayr/shared/lifecycle";
import { createContext, useContext, useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { Drawer, DrawerContent } from "@/components/ui/drawer";
import { Sheet, SheetContent, SheetTitle } from "@/components/ui/sheet";
import type { Candidate } from "@/lib/recurring";
import { cn } from "@/lib/utils";
import { useViewport } from "@/lib/viewport";

import { CandidateReview, amountLine } from "./detected-review";
import type { ReviewPosition } from "./detected-review";
import type { ScheduleActions } from "./menu";
import { useChargeMoney, useDay, useRepeatText } from "./parts";
import { useLeavingRows } from "./row-motion";
import { ROW_HEAD, ROW_WRAP } from "./row-style";

export interface CandidateReviewState {
    candidate: Candidate | null;
    inline: boolean;
    monthlySpend: number;
    onClose: () => void;
    onConfirm: (candidate: Candidate) => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReviewPosition | null;
    returnFocus: (item: string) => HTMLElement | null;
    step?: "next" | "prev";
}

const CandidateReviewContext = createContext<CandidateReviewState | null>(null);

export const CandidateReviewProvider = CandidateReviewContext.Provider;

export function useCandidateReview() {
    return useContext(CandidateReviewContext);
}

const APPROX_PHONE = 48;

function useCandidateLabel(candidate: Candidate) {
    const { ledger } = useDashboard();
    const days = useDay();
    const repeat = useRepeatText();
    return {
        day: days.day(candidate.next.day, ledger.today),
        frequency: repeat.short(candidate.type, candidate.every),
    };
}

function CandidateSubline({ candidate }: { candidate: Candidate }) {
    const label = useCandidateLabel(candidate);
    return (
        <span className="text-muted-foreground text-app-caption whitespace-nowrap">
            {label.frequency} · {label.day}
        </span>
    );
}

function QueueRow({
    actions,
    candidate,
    lit,
    onSelect,
}: {
    actions: ScheduleActions;
    candidate: Candidate;
    lit: boolean;
    onSelect: (key: string) => void;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const words = useIntlayer("dashboard-recurring-detected");
    const leaving = useLeavingRows();
    const cash = useChargeMoney();
    return (
        <div inert={leaving.has(candidate)} className={ROW_WRAP} data-lit={lit || undefined}>
            <div
                className={cn(
                    ROW_HEAD,
                    "flex flex-col gap-2 py-2",
                    "@min-[48rem]:grid @min-[48rem]:grid-cols-[1.3fr_.5fr_1fr_auto] @min-[48rem]:items-center @min-[48rem]:gap-x-[25px] @min-[48rem]:gap-y-0 @min-[48rem]:py-0"
                )}
                data-lit={lit || undefined}
                data-row-head
            >
                <button
                    className="rounded-app-sm flex min-w-0 cursor-pointer items-center justify-between gap-4 p-2 text-start outline-none @min-[48rem]:p-3.5"
                    data-row-main
                    data-recurring-opener={candidate.key}
                    onClick={() => onSelect(candidate.key)}
                    type="button"
                >
                    <span className="flex min-w-0 flex-col gap-1">
                        <span className="text-app-body font-medium wrap-anywhere">{candidate.name}</span>
                        <CandidateSubline candidate={candidate} />
                    </span>
                    <span className="dash-figure text-app-body shrink-0 font-medium whitespace-nowrap">
                        {amountLine(candidate, cash)}
                    </span>
                </button>
                <span className="dash-figure text-muted-foreground text-app-label @min-[48rem]:text-app-ink px-2 @min-[48rem]:px-0">
                    {words.queue.entries({ count: candidate.entries.length })}
                </span>
                <span className="text-muted-foreground text-app-label @min-[48rem]:text-app-ink truncate px-2 @min-[48rem]:px-0">
                    {candidate.accountId === null ? null : <AccountCell id={candidate.accountId} />}
                </span>
                <div className="flex items-center gap-1.5 px-2 @min-[48rem]:justify-end @min-[48rem]:px-0">
                    <Button onClick={() => actions.confirm(candidate)} size="sm" type="button" variant="outline">
                        {copy.detected.confirm}
                    </Button>
                    <Button onClick={() => actions.dismiss(candidate)} size="sm" type="button" variant="ghost">
                        {copy.detected.notRecurring}
                    </Button>
                </div>
            </div>
        </div>
    );
}

function AccountCell({ id }: { id: string }) {
    const { ledger } = useDashboard();
    const name = ledger.books.accounts.find((row) => row.localId === id)?.name ?? "";
    return <span className="block min-w-0 truncate">{name}</span>;
}

function PickerRow({
    candidate,
    lit,
    onSelect,
}: {
    candidate: Candidate;
    lit: boolean;
    onSelect: (key: string) => void;
}) {
    const leaving = useLeavingRows();
    const cash = useChargeMoney();
    return (
        <div
            inert={leaving.has(candidate)}
            className={cn(ROW_WRAP, ROW_HEAD, "border-b-0")}
            data-lit={lit || undefined}
            data-row-head
        >
            <button
                aria-current={lit ? "true" : undefined}
                className="flex min-h-[70px] w-full min-w-0 cursor-pointer items-center justify-between gap-4 p-3.5 text-start outline-none"
                data-row-main
                data-recurring-opener={candidate.key}
                onClick={() => onSelect(candidate.key)}
                type="button"
            >
                <span className="flex min-w-0 flex-col gap-1">
                    <span className="text-app-body font-medium wrap-anywhere">{candidate.name}</span>
                    <CandidateSubline candidate={candidate} />
                </span>
                <span className="dash-figure text-app-body shrink-0 font-medium whitespace-nowrap">
                    {amountLine(candidate, cash)}
                </span>
            </button>
        </div>
    );
}

export function DetectedStrip({
    actions,
    candidates,
    onCollapse,
    onConfirmAll,
    onSelect,
    selected,
}: {
    actions: ScheduleActions;
    candidates: readonly Candidate[];
    onCollapse: () => void;
    onConfirmAll: () => void;
    onSelect: (key: string) => void;
    selected: string | null;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const review = useCandidateReview();
    const phone = useViewport({ below: APPROX_PHONE });
    const surface = useRef<HTMLDivElement>(null);
    const timers = useTimers();
    const inlineCandidate =
        !phone && review?.inline && review.candidate
            ? (candidates.find((each) => each.key === review.candidate?.key) ?? null)
            : null;
    const inline = inlineCandidate !== null && review !== null;
    const closeInline = () => {
        if (!review) {
            return;
        }
        const key = review.candidate?.key;
        review.onClose();
        if (key) {
            timers.frame(() => review.returnFocus(key)?.focus());
        }
    };
    const confirmInline = (candidate: Candidate) => {
        if (!review) {
            return;
        }
        review.onConfirm(candidate);
        timers.frame(() => review.returnFocus(candidate.key)?.focus());
    };
    return (
        <section className="min-w-0">
            <div className="border-app-rule flex min-h-13.5 flex-wrap items-center justify-between gap-2 border-b @min-[48rem]:min-h-[62px]">
                <h2 className="text-app-heading font-semibold">{copy.tabs.detected}</h2>
                <div className="flex flex-wrap items-center gap-1.5">
                    <Button onClick={onCollapse} size="sm" type="button" variant="ghost">
                        {copy.timeline.hide}
                    </Button>
                    {candidates.length > 1 ? (
                        <Button onClick={onConfirmAll} size="sm" type="button" variant="outline">
                            {copy.detected.confirmAll}
                        </Button>
                    ) : null}
                </div>
            </div>
            {inline && inlineCandidate ? (
                <div className="mt-6 grid min-w-0 gap-6 @min-[48rem]:grid-cols-[300px_minmax(0,1fr)]">
                    <div className="min-w-0">
                        {candidates.map((candidate) => (
                            <PickerRow
                                candidate={candidate}
                                key={candidate.key}
                                lit={candidate.key === inlineCandidate.key}
                                onSelect={onSelect}
                            />
                        ))}
                    </div>
                    <div className="border-app-rule min-w-0 @min-[48rem]:border-l @min-[48rem]:pl-[22px]">
                        <CandidateReview
                            actions={actions}
                            candidate={inlineCandidate}
                            mode="rail"
                            monthlySpend={review.monthlySpend}
                            onClose={closeInline}
                            onConfirm={confirmInline}
                            onStep={review.onStep}
                            position={review.position}
                            step={review.step}
                            surface={surface}
                        />
                    </div>
                </div>
            ) : (
                <div className="min-w-0">
                    {candidates.map((candidate) => (
                        <QueueRow
                            actions={actions}
                            candidate={candidate}
                            key={candidate.key}
                            lit={selected === candidate.key}
                            onSelect={onSelect}
                        />
                    ))}
                </div>
            )}
        </section>
    );
}

export function CandidatePanel({
    actions,
    candidate,
    inline = false,
    monthlySpend,
    onClose,
    onConfirm,
    onStep,
    position,
    returnFocus,
    step,
}: {
    actions: ScheduleActions;
    candidate: Candidate | null;
    inline?: boolean;
    monthlySpend: number;
    onClose: () => void;
    onConfirm: (candidate: Candidate) => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReviewPosition | null;
    returnFocus: (item: string) => HTMLElement | null;
    step?: "next" | "prev";
}) {
    const phone = useViewport({ below: APPROX_PHONE });
    const surface = useRef<HTMLDivElement>(null);
    // The panel slides out after the pick clears, and it should carry the candidate with it.
    const [shown, setShown] = useState(candidate);
    if (candidate && candidate !== shown) {
        setShown(candidate);
    }
    if (!shown) {
        return null;
    }
    const content = {
        actions,
        candidate: shown,
        monthlySpend,
        onClose,
        onConfirm,
        onStep,
        position,
        step,
        surface,
    };
    if (phone) {
        return (
            <Drawer
                onOpenChange={(open) => (open ? undefined : onClose())}
                open={candidate !== null}
                showSwipeHandle
                swipeDirection="down"
            >
                <DrawerContent
                    className="app-shell ph-no-capture bg-app-bg text-app-ink rounded-t-app-2xl data-[swipe-direction=down]:rounded-t-app-2xl max-h-[92dvh] data-[swipe-direction=down]:border-t-0"
                    finalFocus={() => returnFocus(shown.key)}
                >
                    <CandidateReview {...content} active={candidate !== null} mode="drawer" />
                </DrawerContent>
            </Drawer>
        );
    }
    if (inline) {
        return null;
    }
    return (
        <Sheet onOpenChange={(open) => (open ? undefined : onClose())} open={candidate !== null}>
            <SheetContent
                className="app-shell ph-no-capture border-app-rule bg-app-bg text-app-ink rounded-app-lg inset-y-3 right-3 h-auto w-[min(440px,calc(100vw-2rem))] max-w-none gap-0 border p-0 shadow-(--shadow-app-sheet) duration-(--duration-app-slide)"
                finalFocus={() => returnFocus(shown.key)}
                side="right"
            >
                <SheetTitle className="sr-only">{shown.name}</SheetTitle>
                <div className="flex min-h-0 flex-1 flex-col overflow-y-auto px-5 py-5">
                    <CandidateReview {...content} active={candidate !== null} mode="rail" showClose />
                </div>
            </SheetContent>
        </Sheet>
    );
}
