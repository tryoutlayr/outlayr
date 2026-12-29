import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import type { Charge } from "@outlayr/money/schedule";
import { useIntlayer } from "react-intlayer";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useEntryOwnership } from "@/lib/entry-ownership";
import type { Candidate, Schedule } from "@/lib/recurring";
import { cn } from "@/lib/utils";

export interface ScheduleActions {
    confirm: (candidate: Candidate) => void;
    dismiss: (candidate: Candidate) => void;
    edit: (schedule: Schedule) => void;
    entries: (schedule: Schedule) => void;
    log: (schedule: Schedule, charge: Charge) => void;
    logAgain: (schedule: Schedule) => void;
    open: (schedule: Schedule, opener?: string) => void;
    pause: (schedule: Schedule) => void;
    remove: (schedule: Schedule) => void;
    restart: (schedule: Schedule) => void;
    resume: (schedule: Schedule) => void;
    stop: (schedule: Schedule) => void;
}

export const DANGER_ITEM =
    "text-app-danger-text! data-highlighted:bg-app-highlight-spend data-highlighted:text-app-danger-text!";

/** Pausing, resuming or deleting takes the charge ahead with it, which may be someone else's to delete. */
export function useHeldByOthers() {
    const { ledger } = useDashboard();
    const { holdsOthers } = useEntryOwnership();
    return (schedule: Schedule) => holdsOthers(schedule, ledger.now);
}

export function ScheduleMenu({
    actions,
    className,
    dueCharge,
    schedule,
    withEntries = false,
}: {
    actions: ScheduleActions;
    className?: string;
    dueCharge?: Charge;
    schedule: Schedule;
    withEntries?: boolean;
}) {
    const words = useIntlayer("dashboard-recurring");
    const copy = words.actions;
    const { state } = schedule;
    const held = useHeldByOthers()(schedule);
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={copy.more({ name: schedule.name }).value}
                        className={cn("text-muted-foreground hover:text-app-ink", className)}
                        onClick={(event) => event.stopPropagation()}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreHorizontalIcon} size={18} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" alignOffset={-4} className="w-52 transition-none" sideOffset={4}>
                {dueCharge ? (
                    <DropdownMenuItem onClick={() => actions.log(schedule, dueCharge)}>{copy.logIt}</DropdownMenuItem>
                ) : null}
                {state === "stopped" ? null : (
                    <DropdownMenuItem onClick={() => actions.edit(schedule)}>{copy.edit}</DropdownMenuItem>
                )}
                {state === "active" && !held ? (
                    <DropdownMenuItem onClick={() => actions.pause(schedule)}>{copy.pause}</DropdownMenuItem>
                ) : null}
                {state === "paused" && !held ? (
                    <DropdownMenuItem onClick={() => actions.resume(schedule)}>{copy.resume}</DropdownMenuItem>
                ) : null}
                {state === "stopped" ? (
                    <DropdownMenuItem onClick={() => actions.restart(schedule)}>{copy.restart}</DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onClick={() => actions.logAgain(schedule)}>{copy.logAgain}</DropdownMenuItem>
                {withEntries && state !== "paused" ? (
                    <DropdownMenuItem onClick={() => actions.entries(schedule)}>
                        {words.drawer.allEntries}
                    </DropdownMenuItem>
                ) : null}
                {state === "active" ? (
                    <DropdownMenuItem className={DANGER_ITEM} onClick={() => actions.stop(schedule)}>
                        {copy.stop}
                    </DropdownMenuItem>
                ) : null}
                {held ? null : (
                    <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={DANGER_ITEM}
                            onClick={() => actions.remove(schedule)}
                            variant="destructive"
                        >
                            {copy.delete}
                        </DropdownMenuItem>
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
