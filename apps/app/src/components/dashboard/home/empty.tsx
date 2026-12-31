import type { ReactNode } from "react";

import { TableCell, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";

export interface EmptyProps {
    action?: ReactNode;
    body?: ReactNode;
    /** Extra content under the message, such as real figures or a Details panel. */
    children?: ReactNode;
    /** Drops the side padding, for an empty with no border around it that lines up with the page heading. */
    flush?: boolean;
    /** `row` sits inside a table body; `list` replaces a whole table; `dock` fits a side panel. */
    kind?: "row" | "list" | "panel" | "dock";
    /** Enter motion for the message, when it replaces a load rather than an empty list. */
    messageClassName?: string;
    /** Announces the message as a polite status, for a slot that failed to load. */
    messageLive?: boolean;
    /** Columns the `row` spans, so it covers the table's real head. */
    span?: number;
    title: ReactNode;
}

export type EmptyContent = Pick<EmptyProps, "action" | "body" | "title">;

const PAD = { dock: "px-4 py-3", list: "px-4 py-8", panel: "flex flex-1 flex-col gap-5 p-5" } as const;

function Message({
    action,
    body,
    className,
    messageLive,
    title,
}: Pick<EmptyProps, "action" | "body" | "messageLive" | "title"> & { className?: string }) {
    return (
        <div className={cn("flex flex-wrap items-center justify-between gap-x-6 gap-y-4", className)}>
            <div
                aria-live={messageLive ? "polite" : undefined}
                className="min-w-0"
                role={messageLive ? "status" : undefined}
            >
                <p className="text-app-body text-foreground font-medium">{title}</p>
                {body ? <p className="text-muted-foreground text-app-label mt-1 max-w-96">{body}</p> : null}
            </div>
            {action ? <div className="flex max-w-full min-w-0 flex-wrap items-center gap-2">{action}</div> : null}
        </div>
    );
}

/** A settled empty: one title, one line and the screen's real action. Outlines belong to the pending view only. */
export function Empty({ children, flush = false, kind = "panel", messageClassName, span = 1, ...message }: EmptyProps) {
    if (kind === "row") {
        return (
            <>
                <TableRow className="border-b-0 hover:bg-transparent">
                    <TableCell className="py-1.5 first:ps-4 last:pe-4" colSpan={span}>
                        {/* The table scrolls sideways on a phone, so the message pins to the screen. */}
                        <Message
                            {...message}
                            className={cn(
                                "sticky start-0 max-w-[calc(100vw-4.5rem)] whitespace-normal",
                                messageClassName
                            )}
                        />
                    </TableCell>
                </TableRow>
                {children}
            </>
        );
    }
    return (
        <div className={cn(PAD[kind], flush && "px-0")}>
            <Message {...message} className={messageClassName} />
            {children}
        </div>
    );
}
