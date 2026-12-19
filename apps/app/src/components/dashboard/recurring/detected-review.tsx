import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useNavigate } from "@tanstack/react-router";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import { DrawerTitle } from "@/components/ui/drawer";
import { candidateCharges } from "@/lib/recurring";
import type { Candidate } from "@/lib/recurring";
import { cn } from "@/lib/utils";

import { useDateFormat } from "../home/format";
import { DockedKeys } from "./dock";
import type { ScheduleActions } from "./menu";
import { useAccountName, useCategoryLook, useChargeMoney, useDay, useRepeatText } from "./parts";

const APPROX_CENT = 0.005;
const DAY_MS = 86_400_000;
const NEXT_CHARGES = 3;

export interface ReviewPosition {
    at: string;
    total: string;
}

export function amountLine(candidate: Candidate, cash: ReturnType<typeof useChargeMoney>) {
    const [first] = candidate.entries;
    const differs =
        first !== undefined && candidate.entries.some((entry) => Math.abs(entry.worth - first.worth) > APPROX_CENT);
    return `${differs ? "~" : ""}${cash.plain(candidate.worth)}`;
}

function perMonthLine(candidate: Candidate, cash: ReturnType<typeof useChargeMoney>) {
    const [first] = candidate.entries;
    const differs =
        first !== undefined && candidate.entries.some((entry) => Math.abs(entry.worth - first.worth) > APPROX_CENT);
    return `${differs ? "~" : ""}${cash.plain(candidate.perMonth)}`;
}

function gapDays(from: string, to: string) {
    return Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);
}

function FactRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2.5">
            <span className="text-muted-foreground min-w-0 wrap-anywhere">{label}</span>
            <span className="flex min-w-0 items-center justify-end gap-2 text-end wrap-anywhere">{children}</span>
        </div>
    );
}

function EvidenceRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="text-app-label border-app-rule flex min-h-[50px] items-center justify-between gap-3 border-b py-2">
            <span className="text-muted-foreground min-w-0 wrap-anywhere">{label}</span>
            <span className="flex min-w-0 shrink-0 items-center justify-end gap-3 text-end">{children}</span>
        </div>
    );
}

function StepButtons({ onStep, position }: { onStep: ((by: 1 | -1) => void) | null; position: ReviewPosition | null }) {
    const copy = useIntlayer("dashboard-recurring");
    const words = useIntlayer("dashboard-recurring-detected");
    const step = "text-muted-foreground hover:text-app-ink size-8";
    if (onStep === null && position === null) {
        return null;
    }
    return (
        <div className="flex shrink-0 items-center gap-0.5">
            {onStep ? (
                <Button
                    aria-label={copy.drawer.previousItem.value}
                    className={step}
                    onClick={() => onStep(-1)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowUp01Icon} size={16} />
                </Button>
            ) : null}
            {position ? (
                <span className="dash-figure text-muted-foreground text-app-label min-w-8 text-center tabular-nums">
                    {words.review.position({ at: position.at, total: position.total })}
                </span>
            ) : null}
            {onStep ? (
                <Button
                    aria-label={copy.drawer.nextItem.value}
                    className={step}
                    onClick={() => onStep(1)}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <Glyph icon={ArrowDown01Icon} size={16} />
                </Button>
            ) : null}
        </div>
    );
}

interface ReviewProps {
    actions: ScheduleActions;
    active?: boolean;
    candidate: Candidate;
    monthlySpend: number;
    onClose: () => void;
    onConfirm: (candidate: Candidate) => void;
    onStep: ((by: 1 | -1) => void) | null;
    position: ReviewPosition | null;
    showClose?: boolean;
    step?: "next" | "prev";
    surface: RefObject<HTMLDivElement | null>;
}

function useReviewData(candidate: Candidate, monthlySpend: number) {
    const copy = useIntlayer("dashboard-recurring");
    const { test } = useIntlayer("dashboard-rules");
    const { ledger } = useDashboard();
    const navigate = useNavigate();
    const days = useDay();
    const date = useDateFormat();
    const repeat = useRepeatText();
    const accountName = useAccountName();
    const categoryLook = useCategoryLook();
    const cash = useChargeMoney();
    const entries = candidate.entries
        .toSorted((a, b) => a.at - b.at)
        .map((entry, index, all) => {
            const previous = all[index - 1];
            return { entry, gap: previous ? gapDays(previous.day, entry.day) : null };
        });
    const category = categoryLook(candidate.categoryId)?.name ?? test.noCategory.value;
    const account = accountName(candidate.accountId);
    const frequency = repeat.short(candidate.type, candidate.every);
    const charges = candidateCharges(candidate, ledger.offsetAt, NEXT_CHARGES);
    const oldest = candidate.entries.toSorted((a, b) => a.at - b.at).at(0);
    const seeEntries = () =>
        navigate({
            search: { from: oldest?.day, q: candidate.name, to: ledger.today },
            to: "/transactions",
        });
    const nextSpend = monthlySpend + (candidate.income ? 0 : candidate.perMonth);
    return {
        account,
        cash,
        category,
        charges,
        copy,
        date,
        days,
        entries,
        frequency,
        ledger,
        nextSpend,
        seeEntries,
    };
}

function SelectedFacts({
    account,
    candidate,
    category,
    date,
    frequency,
}: {
    account: string;
    candidate: Candidate;
    category: string;
    date: ReturnType<typeof useDateFormat>;
    frequency: string;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const words = useIntlayer("dashboard-recurring-detected");
    return (
        <div className="grid grid-cols-2 items-start gap-x-9">
            <dl className="flex min-w-0 flex-col">
                {candidate.accountId === null ? null : <FactRow label={copy.fields.account}>{account}</FactRow>}
                <FactRow label={copy.fields.category}>{category}</FactRow>
            </dl>
            <dl className="flex min-w-0 flex-col">
                <FactRow label={copy.fields.repeats}>{frequency}</FactRow>
                <FactRow label={words.review.firstPayment}>
                    <span className="dash-figure whitespace-nowrap">{date.full(candidate.next.day)}</span>
                </FactRow>
            </dl>
        </div>
    );
}

function MatchedEvidence({
    candidate,
    entries,
    today,
}: {
    candidate: Candidate;
    entries: ReturnType<typeof useReviewData>["entries"];
    today: string;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const cash = useChargeMoney();
    const days = useDay();
    return (
        <div className="flex flex-col">
            {entries.map(({ entry, gap }) => (
                <EvidenceRow key={entry.id} label={days.day(entry.day, today)}>
                    {gap === null ? null : (
                        <span className="dash-figure text-muted-foreground text-app-caption whitespace-nowrap">
                            {copy.detected.gapDays({ count: gap })}
                        </span>
                    )}
                    <span className="dash-figure whitespace-nowrap">{cash.plain(entry.worth)}</span>
                </EvidenceRow>
            ))}
            <div className="text-app-label flex items-center justify-between gap-3 py-3.5">
                <span className="min-w-0">
                    {entries.length === 1
                        ? copy.detail.paymentsOne
                        : copy.detail.payments({ count: String(entries.length) })}
                </span>
                <span className="dash-figure shrink-0 whitespace-nowrap">{cash.plain(candidate.total)}</span>
            </div>
        </div>
    );
}

function MatchedEvidencePhone({
    entries,
    today,
}: {
    entries: ReturnType<typeof useReviewData>["entries"];
    today: string;
}) {
    const copy = useIntlayer("dashboard-recurring");
    const cash = useChargeMoney();
    const days = useDay();
    return (
        <div className="flex flex-col">
            {entries.map(({ entry, gap }) => (
                <div
                    className="text-app-body border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2"
                    key={entry.id}
                >
                    <span className="text-muted-foreground min-w-0 wrap-anywhere">
                        {days.day(entry.day, today)}
                        {gap === null ? null : (
                            <>
                                {" · "}
                                {copy.detected.gapDays({ count: gap })}
                            </>
                        )}
                    </span>
                    <span className="dash-figure shrink-0 whitespace-nowrap">{cash.plain(entry.worth)}</span>
                </div>
            ))}
        </div>
    );
}

function ChargeRows({
    candidate,
    charges,
    today,
}: {
    candidate: Candidate;
    charges: ReturnType<typeof useReviewData>["charges"];
    today: string;
}) {
    const cash = useChargeMoney();
    const days = useDay();
    return (
        <div className="flex flex-col">
            {charges.map((charge) => (
                <EvidenceRow key={charge.day} label={days.day(charge.day, today)}>
                    <span className="dash-figure whitespace-nowrap">{cash.plain(candidate.worth)}</span>
                </EvidenceRow>
            ))}
        </div>
    );
}

function ChargeRowsPhone({
    candidate,
    charges,
    today,
}: {
    candidate: Candidate;
    charges: ReturnType<typeof useReviewData>["charges"];
    today: string;
}) {
    const cash = useChargeMoney();
    const days = useDay();
    return (
        <div className="flex flex-col">
            {charges.map((charge) => (
                <div
                    className="text-app-label border-app-rule flex min-h-11 items-center justify-between gap-3 border-b py-2"
                    key={charge.day}
                >
                    <span className="min-w-0">{days.day(charge.day, today)}</span>
                    <span className="dash-figure shrink-0 whitespace-nowrap">{cash.plain(candidate.worth)}</span>
                </div>
            ))}
        </div>
    );
}

function RailReview({
    actions,
    active = true,
    candidate,
    monthlySpend,
    onClose,
    onConfirm,
    onStep,
    position,
    showClose = false,
    step,
    surface,
}: ReviewProps) {
    const copy = useIntlayer("dashboard-recurring");
    const dialogs = useIntlayer("dashboard-recurring-dialogs");
    const words = useIntlayer("dashboard-recurring-detected");
    const { cash, category, account, date, entries, frequency, charges, ledger, nextSpend, seeEntries } = useReviewData(
        candidate,
        monthlySpend
    );
    return (
        <div className="flex min-w-0 flex-col" data-candidate-review ref={surface}>
            <DockedKeys active={active} onClose={onClose} onStep={onStep} surface={surface} />
            <div className="flex items-start justify-between gap-3">
                <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
                    <h2 className="text-app-heading min-w-0 font-semibold wrap-anywhere">{candidate.name}</h2>
                    <span className="dash-figure text-muted-foreground text-app-label whitespace-nowrap">
                        {words.review.perMonth({ amount: perMonthLine(candidate, cash) })}
                    </span>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                    <StepButtons onStep={onStep} position={position} />
                    {showClose ? (
                        <Button
                            aria-label={dialogs.actions.close.value}
                            className="text-muted-foreground hover:text-app-ink size-8"
                            onClick={onClose}
                            size="icon-sm"
                            type="button"
                            variant="ghost"
                        >
                            <Glyph icon={Cancel01Icon} size={18} />
                        </Button>
                    ) : null}
                </div>
            </div>
            <div className={cn("flex min-w-0 flex-col", step && "app-step-in")} data-step={step} key={candidate.key}>
                <section className="border-app-rule mt-1 border-b py-5">
                    <SelectedFacts
                        account={account}
                        candidate={candidate}
                        category={category}
                        date={date}
                        frequency={frequency}
                    />
                </section>
                <div className="border-app-rule grid grid-cols-2 items-start gap-x-9 border-b pt-1.5 pb-4.5">
                    <section className="min-w-0">
                        <div className="border-app-rule flex min-h-[62px] items-center justify-between gap-2 border-b">
                            <h3 className="text-app-heading font-semibold">{copy.detected.matchedEntries}</h3>
                            <Button className="-me-2" onClick={seeEntries} size="sm" type="button" variant="ghost">
                                {copy.detected.seeEntries}
                            </Button>
                        </div>
                        <MatchedEvidence candidate={candidate} entries={entries} today={ledger.today} />
                    </section>
                    <section className="min-w-0">
                        <div className="border-app-rule flex min-h-[62px] items-center justify-between gap-2 border-b">
                            <h3 className="text-app-heading font-semibold">{copy.detected.ifConfirmed}</h3>
                        </div>
                        <ChargeRows candidate={candidate} charges={charges} today={ledger.today} />
                        <div className="text-app-label flex items-center justify-between gap-3 py-3.5">
                            <span className="min-w-0">{words.review.newMonthlySpend}</span>
                            <span className="dash-figure shrink-0 whitespace-nowrap">{cash.plain(nextSpend)}</span>
                        </div>
                    </section>
                </div>
                <div className="border-app-rule flex min-h-20 flex-wrap items-center justify-between gap-2 border-b">
                    <Button className="-ms-2" onClick={seeEntries} size="sm" type="button" variant="ghost">
                        {copy.detected.seeEntries}
                    </Button>
                    <div className="flex flex-wrap items-center gap-2">
                        <Button
                            onClick={() => {
                                actions.dismiss(candidate);
                                onClose();
                            }}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {copy.detected.notRecurring}
                        </Button>
                        <Button onClick={() => actions.confirm(candidate)} size="sm" type="button" variant="outline">
                            {copy.detected.editFirst}
                        </Button>
                        <Button onClick={() => onConfirm(candidate)} size="sm" type="button" variant="default">
                            {copy.detected.confirm}
                        </Button>
                    </div>
                </div>
            </div>
        </div>
    );
}

function DrawerReview({
    actions,
    active = true,
    candidate,
    monthlySpend,
    onClose,
    onConfirm,
    onStep,
    position,
    step,
    surface,
}: ReviewProps) {
    const copy = useIntlayer("dashboard-recurring");
    const dialogs = useIntlayer("dashboard-recurring-dialogs");
    const words = useIntlayer("dashboard-recurring-detected");
    const { cash, category, account, entries, frequency, charges, ledger, seeEntries } = useReviewData(
        candidate,
        monthlySpend
    );
    const subline = [account, category, frequency].filter((part) => part !== "").join(" · ");
    const title = position
        ? words.review.titlePosition({ at: position.at, name: candidate.name, total: position.total })
        : candidate.name;
    return (
        <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col" data-candidate-review ref={surface}>
            <DockedKeys active={active} onClose={onClose} onStep={onStep} surface={surface} />
            <div className="shrink-0 px-4 pt-3">
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                        <DrawerTitle className="text-app-heading text-app-ink min-w-0 leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal">
                            {title}
                        </DrawerTitle>
                        <p className="text-app-body text-app-ink mt-1 min-w-0 wrap-anywhere">{subline}</p>
                    </div>
                    <Button
                        aria-label={dialogs.actions.close.value}
                        className="text-muted-foreground hover:text-app-ink -me-2 size-9 shrink-0"
                        onClick={onClose}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <Glyph icon={Cancel01Icon} size={20} />
                    </Button>
                </div>
            </div>
            <div
                className={cn("min-h-0 flex-1 overflow-y-auto px-4 pt-4 pb-2", step && "app-step-in")}
                data-step={step}
                key={candidate.key}
            >
                <div className="flex items-center justify-between gap-3">
                    <span className="dash-figure text-app-body whitespace-nowrap">
                        {words.review.perMonth({ amount: perMonthLine(candidate, cash) })}
                    </span>
                    <StepButtons onStep={onStep} position={null} />
                </div>
                <section className="mt-4 min-w-0">
                    <h3 className="text-app-title font-semibold">{copy.detected.matchedEntries}</h3>
                    <div className="mt-1">
                        <MatchedEvidencePhone entries={entries} today={ledger.today} />
                    </div>
                </section>
                <section className="mt-4 min-w-0">
                    <h3 className="text-app-title font-semibold">{copy.fields.nextCharges}</h3>
                    <div className="mt-1">
                        <ChargeRowsPhone candidate={candidate} charges={charges} today={ledger.today} />
                    </div>
                </section>
                <div className="mt-4 flex items-center justify-between gap-2">
                    <Button className="-ms-2" onClick={seeEntries} size="default" type="button" variant="ghost">
                        {copy.detected.seeEntries}
                    </Button>
                    <Button
                        className="-me-2"
                        onClick={() => {
                            actions.dismiss(candidate);
                            onClose();
                        }}
                        size="default"
                        type="button"
                        variant="ghost"
                    >
                        {copy.detected.notRecurring}
                    </Button>
                </div>
            </div>
            <div className="border-app-rule shrink-0 border-t px-4 pt-3.5 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
                <div className="flex items-center gap-2.5">
                    <Button
                        className="min-h-11 flex-1"
                        onClick={() => actions.confirm(candidate)}
                        type="button"
                        variant="outline"
                    >
                        {copy.detected.editFirst}
                    </Button>
                    <Button
                        className="min-h-11 flex-1"
                        onClick={() => onConfirm(candidate)}
                        type="button"
                        variant="default"
                    >
                        {copy.detected.confirm}
                    </Button>
                </div>
            </div>
        </div>
    );
}

export function CandidateReview(props: ReviewProps & { mode: "rail" | "drawer" }) {
    if (props.mode === "drawer") {
        return <DrawerReview {...props} />;
    }
    return <RailReview {...props} />;
}
