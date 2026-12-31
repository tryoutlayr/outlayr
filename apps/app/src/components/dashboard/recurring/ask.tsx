import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import type { Schedule } from "@/lib/recurring";
import { restartCharge } from "@/lib/recurring-writes";

import { ConfirmShell } from "./dialog-shell";
import { useDay, useRepeatText } from "./parts";

// Two equal answers share 288px at 320, so a long label like German Stop wraps instead of widening the dialog.
export const ANSWER = "h-auto min-h-app-control py-1.5 leading-tight whitespace-normal";

export type AskKind = "restart" | "skip" | "stop";

type AskLedger = Parameters<typeof restartCharge>[0];

const askable = (kind: AskKind, schedule: Schedule, ledger: AskLedger) => {
    if (kind === "restart") {
        return schedule.state === "stopped" && restartCharge(ledger, schedule) !== null;
    }
    return schedule.state === "active" && (kind === "stop" || schedule.due.length > 0);
};

/** Everything the question reads off the schedule, so approval writes only what the person saw. */
const askSeen = (kind: AskKind, schedule: Schedule, ledger: AskLedger) =>
    kind === "restart"
        ? `${schedule.state}|${restartCharge(ledger, schedule)?.at ?? ""}`
        : `${schedule.state}|${schedule.due.map((each) => each.at).join(",")}|${schedule.next?.at ?? ""}|${schedule.carrier?.date ?? ""}`;

export interface ScheduleAskView {
    action: ReactNode;
    actionVariant: "default" | "destructive";
    approve: () => boolean;
    lines: { key: string; text: ReactNode }[];
    stale: boolean;
    title: ReactNode;
}

/** The question and its write guard, so a form can show the same step inside its own dialog. */
export function useScheduleAsk({
    kind,
    onApprove,
    onClose,
    open,
    schedule,
}: {
    kind: AskKind;
    onApprove: (schedule: Schedule) => void;
    onClose: () => void;
    open: boolean;
    schedule: Schedule | null;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const { ledger } = useDashboard();
    const days = useDay();
    const repeat = useRepeatText();
    // The question keeps its last schedule through the exit, after a write may have replaced it.
    const [shown, setShown] = useState(schedule);
    if (schedule && schedule !== shown) {
        setShown(schedule);
    }
    const [seen, setSeen] = useState(() => (schedule ? askSeen(kind, schedule, ledger) : null));
    const [changed, setChanged] = useState(false);
    const [sent, setSent] = useState(false);
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setSeen(schedule ? askSeen(kind, schedule, ledger) : null);
            setChanged(false);
            setSent(false);
        }
    }
    if (!shown) {
        return null;
    }
    const day = (each: string) => days.day(each, ledger.today);
    const { due, next } = shown;
    const lines: { key: string; text: ReactNode }[] = [];
    let title: ReactNode = copy.actions.skip;
    let action: ReactNode = copy.actions.skip;
    let actionVariant: "default" | "destructive" = "default";
    if (kind === "skip") {
        const [first] = due;
        const last = due.at(-1);
        if (first && last && due.length > 1) {
            title = copy.ask.skipMany({ count: String(due.length) });
            action = due.length === 2 ? copy.ask.skipActionTwo : copy.actions.skip;
            lines.push(
                {
                    key: "clear",
                    text:
                        due.length === 2
                            ? copy.ask.skipBodyTwo({
                                  from: day(first.day),
                                  name: shown.name,
                                  to: day(last.day),
                              })
                            : copy.ask.skipBodyMany({
                                  from: day(first.day),
                                  name: shown.name,
                                  to: day(last.day),
                              }),
                },
                {
                    key: "next",
                    text: next ? copy.ask.skipNextMany({ date: day(next.day) }) : copy.ask.skipEndNote,
                }
            );
        } else if (first) {
            title = copy.ask.skipOne({ date: day(first.day) });
            if (next) {
                lines.push(
                    { key: "clear", text: copy.ask.skipBodyOne({ name: shown.name }) },
                    { key: "next", text: copy.ask.skipNext({ date: day(next.day) }) }
                );
            } else {
                lines.push({ key: "clear", text: copy.ask.skipBodyLast({ name: shown.name }) });
            }
        }
    } else if (kind === "stop") {
        title = copy.ask.stopTitle({ name: shown.name });
        action = copy.actions.stop;
        actionVariant = "destructive";
        const [first] = due;
        if (due.length === 1 && first) {
            lines.push({ key: "body", text: copy.ask.stopBodyDue({ date: day(first.day) }) });
        } else if (due.length > 1) {
            lines.push({ key: "body", text: copy.ask.stopBodyDueMany({ count: String(due.length) }) });
        } else if (next && next.at === shown.carrier?.date) {
            lines.push({ key: "body", text: copy.ask.stopBodyPending({ date: day(next.day) }) });
        } else {
            lines.push({ key: "body", text: copy.ask.stopBody });
        }
    } else {
        const resume = restartCharge(ledger, shown);
        title = copy.ask.restartTitle({ name: shown.name });
        action = copy.actions.restart;
        if (resume) {
            lines.push({
                key: "resume",
                text: copy.ask.restartBody({
                    date: days.day(resume.day, ""),
                    repeats: repeat.short(shown.chain.type, shown.chain.every),
                }),
            });
        }
    }
    const stale = changed || schedule === null || seen !== askSeen(kind, schedule, ledger);
    if (stale && kind === "skip" && due.length > 1 && next) {
        const [first] = due;
        const last = due.at(-1);
        if (first && last) {
            lines.length = 0;
            lines.push({
                key: "stale",
                text: copy.ask.staleSkipMany({
                    date: day(next.day),
                    from: day(first.day),
                    name: shown.name,
                    to: day(last.day),
                }),
            });
        }
    }
    const approve = () => {
        if (sent) {
            return false;
        }
        // Gone, or no longer in a state this applies to: the action just closes.
        if (!schedule || !askable(kind, schedule, ledger)) {
            onClose();
            return false;
        }
        const now = askSeen(kind, schedule, ledger);
        if (now !== seen) {
            setSeen(now);
            setChanged(true);
            return false;
        }
        setSent(true);
        onApprove(schedule);
        return true;
    };
    return { action, actionVariant, approve, lines, stale, title };
}

export function ScheduleAskBody({ view }: { view: ScheduleAskView }) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    return (
        <span className="grid gap-2">
            {view.stale ? <span className="block">{copy.ask.staleChanged}</span> : null}
            {view.lines.map((line) => (
                <span className="block" key={line.key}>
                    {line.text}
                </span>
            ))}
        </span>
    );
}

/** Asks before a skip, stop or restart. `schedule` is the live one, null once it is gone. */
export function ScheduleAsk({
    finalFocus,
    kind,
    onApprove,
    onClose,
    onExited,
    open,
    schedule,
}: {
    finalFocus?: () => HTMLElement | null;
    kind: AskKind;
    onApprove: (schedule: Schedule) => void;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    schedule: Schedule | null;
}) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    const view = useScheduleAsk({ kind, onApprove, onClose, open, schedule });
    if (!view) {
        return null;
    }
    return (
        <ConfirmShell
            finalFocus={finalFocus}
            footer={
                <>
                    <Button className={ANSWER} onClick={onClose} type="button" variant="secondary">
                        {copy.actions.cancel}
                    </Button>
                    <Button
                        className={ANSWER}
                        onClick={() => {
                            if (view.approve()) {
                                onClose();
                            }
                        }}
                        type="button"
                        variant={view.actionVariant}
                    >
                        {view.action}
                    </Button>
                </>
            }
            onClose={onClose}
            open={open}
            onExited={onExited}
            title={view.title}
        >
            <ScheduleAskBody view={view} />
        </ConfirmShell>
    );
}
