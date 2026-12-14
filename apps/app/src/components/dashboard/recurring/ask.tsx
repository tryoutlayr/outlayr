import { AlertDialog } from "panelui-web/alert-dialog";
import { useState } from "react";
import type { MouseEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AlertDialogContent } from "@/components/ui/alert-dialog-content";
import type { Schedule } from "@/lib/recurring";
import { restartCharge } from "@/lib/recurring-writes";

import { useDay, useRepeatText } from "./parts";

// Two equal answers share 288px at 320, so a long label like German Stop wraps instead of widening the dialog.
const ANSWER = "h-auto min-h-11 py-2 leading-tight whitespace-normal";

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

/** Asks before a skip, stop or restart. `schedule` is the live one, null once it is gone. */
export function ScheduleAsk({
    finalFocus,
    kind,
    onApprove,
    onClose,
    open,
    schedule,
}: {
    finalFocus?: () => HTMLElement | null;
    kind: AskKind;
    onApprove: (schedule: Schedule) => void;
    onClose: () => void;
    open: boolean;
    schedule: Schedule | null;
}) {
    const { ask, actions, cancel } = useIntlayer("dashboard-recurring");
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
    let title: ReactNode = ask.skip;
    let action: ReactNode = ask.skip;
    if (kind === "skip") {
        const [first] = due;
        const last = due.at(-1);
        if (first && last && due.length > 1) {
            title = ask.skipMany({ count: String(due.length) });
            lines.push({ key: "range", text: ask.skipRange({ from: day(first.day), to: day(last.day) }) });
        } else if (first) {
            title = ask.skipOne({ date: day(first.day) });
        }
        lines.push({ key: "next", text: next ? ask.skipNext({ date: day(next.day) }) : ask.skipLast });
    } else if (kind === "stop") {
        title = ask.stopTitle({ name: shown.name });
        action = actions.stop;
        lines.push({ key: "body", text: ask.stopBody });
        if (due.length > 0) {
            lines.push({ key: "due", text: ask.stopDue });
        } else if (next && next.at === shown.carrier?.date) {
            lines.push({ key: "pending", text: ask.stopPending({ date: day(next.day) }) });
        }
    } else {
        const resume = restartCharge(ledger, shown);
        title = ask.restartTitle({ name: shown.name });
        action = actions.restart;
        if (resume) {
            lines.push({
                key: "resume",
                text: ask.restartBody({
                    date: day(resume.day),
                    repeats: repeat.word(shown.chain.type, shown.chain.every),
                }),
            });
        }
    }
    const stale = changed || schedule === null || seen !== askSeen(kind, schedule, ledger);
    const approve = (event: MouseEvent) => {
        if (sent) {
            event.preventDefault();
            return;
        }
        // Gone, or no longer in a state this applies to: the action just closes.
        if (!schedule || !askable(kind, schedule, ledger)) {
            return;
        }
        const now = askSeen(kind, schedule, ledger);
        if (now !== seen) {
            event.preventDefault();
            setSeen(now);
            setChanged(true);
            return;
        }
        setSent(true);
        onApprove(schedule);
    };
    return (
        <AlertDialog onOpenChange={(opening) => opening || onClose()} open={open}>
            <AlertDialogContent finalFocus={finalFocus}>
                <AlertDialog.Title className="wrap-anywhere">{title}</AlertDialog.Title>
                <AlertDialog.Description className="text-wrap">
                    {lines.map((line) => (
                        <span className="block" key={line.key}>
                            {line.text}
                        </span>
                    ))}
                </AlertDialog.Description>
                <output className="text-app-warn text-app-label block empty:hidden">
                    {stale ? ask.changed : null}
                </output>
                <AlertDialog.Footer>
                    <AlertDialog.Cancel className={ANSWER}>{cancel}</AlertDialog.Cancel>
                    <AlertDialog.Action className={ANSWER} onClick={approve}>
                        {action}
                    </AlertDialog.Action>
                </AlertDialog.Footer>
            </AlertDialogContent>
        </AlertDialog>
    );
}
