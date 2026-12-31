import { useOnChange, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useHotkeys } from "@tanstack/react-hotkeys";
import { useBlocker } from "@tanstack/react-router";
import { useRef, useState } from "react";
import { flushSync } from "react-dom";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import type { MoveQuestion } from "@/lib/email-questions";
import type { EntryDraft } from "@/lib/entry-writes";

import type { FoldedRow } from "../home/rows";
import { useHandler } from "./use-handler";

export type QueueKind = "review" | "uncategorized";

const nextAfter = (rows: readonly FoldedRow[], skipped: ReadonlySet<string>, id: string) => {
    const at = rows.findIndex((row) => row.id === id);
    for (let index = at + 1; index < rows.length; index += 1) {
        const row = rows[index];
        if (row && !skipped.has(row.id)) {
            return row.id;
        }
    }
    return undefined;
};

const before = (rows: readonly FoldedRow[], skipped: ReadonlySet<string>, id: string) => {
    const at = rows.findIndex((row) => row.id === id);
    for (let index = at - 1; index >= 0; index -= 1) {
        const row = rows[index];
        if (row && !skipped.has(row.id)) {
            return row.id;
        }
    }
    return undefined;
};

/** The next entry forward, then the first one left behind, so a queue still advances from its last row. */
const nextOf = (rows: readonly FoldedRow[], skipped: ReadonlySet<string>, id: string) =>
    nextAfter(rows, skipped, id) ?? rows.find((row) => row.id !== id && !skipped.has(row.id))?.id;

export function QueueProgress({ position, total }: { position: number; total: number }) {
    const words = useIntlayer("dashboard-review-desk");
    const percent = total > 0 ? Math.min(100, Math.round((position / total) * 100)) : 0;
    return (
        <span className="inline-flex min-w-0 items-center gap-2.5">
            <output aria-live="polite" className="text-muted-foreground text-app-label min-w-0 font-mono tabular-nums">
                {words.position({ at: String(position), total: String(total) })}
            </output>
            <span aria-hidden className="bg-app-fill block h-[3px] w-24 shrink-0 overflow-hidden">
                <span
                    className="bg-app-tint block h-full transition-[width] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve)"
                    style={{ width: `${percent}%` }}
                />
            </span>
        </span>
    );
}

export function QueueBarTitle({ label, position, total }: { label: string; position: number; total: number }) {
    return (
        <span className="flex min-w-0 items-center gap-2">
            <span className="text-app-ink text-app-label min-w-0 truncate font-normal">{label}</span>
            <span aria-hidden className="text-muted-foreground">
                ·
            </span>
            <QueueProgress position={position} total={total} />
        </span>
    );
}

export function QueueDone({
    empty,
    onExit,
    onReviewSkipped,
    skipped,
}: {
    empty: boolean;
    onExit: () => void;
    onReviewSkipped: () => void;
    skipped: number;
}) {
    const words = useIntlayer("dashboard-review-desk");
    const done = skipped > 0 && !empty;
    const primary = useRef<HTMLButtonElement>(null);
    useOnMount(() => {
        primary.current?.focus();
    });
    return (
        <div
            aria-live="polite"
            className="flex min-h-64 flex-col items-center justify-center gap-3 px-6 py-16 text-center"
        >
            <h2 className="text-app-title font-semibold">{done ? words.done.skippedTitle : words.done.emptyTitle}</h2>
            <p className="text-app-label text-muted-foreground max-w-sm">
                {done ? words.done.skippedLine({ count: String(skipped) }) : words.done.emptyLine}
            </p>
            {done ? (
                <Button look="panel" onClick={onReviewSkipped} ref={primary} type="button">
                    {words.done.reviewSkipped}
                </Button>
            ) : (
                <Button look="panel" onClick={onExit} ref={primary} type="button">
                    {words.done.back}
                </Button>
            )}
        </div>
    );
}

export interface QueuePaneProps {
    kind: QueueKind;
    onCategorize: (categoryId: string) => void;
    onCategoryCreated: () => void;
    onPrimary: () => void;
    onSkip: () => void;
    busy: boolean;
    /** What a bank email left open about the entry on screen. */
    question: QueueQuestion | null;
}

export interface QueueQuestion {
    onAnswered: (question: MoveQuestion, kind: "move" | "notMove") => void;
    onAnswering: (question: MoveQuestion | null) => void;
    question: MoveQuestion;
}

export interface QueueChromeProps extends QueuePaneProps {
    done: boolean;
    empty: boolean;
    label: string;
    onExit: () => void;
    onReviewSkipped: () => void;
    position: number;
    skippedCount: number;
    total: number;
}

interface PassState {
    following: { from: string; to: string | undefined } | null;
    key: string;
    leaving: { row: FoldedRow; token: number } | null;
    positions: Map<string, number>;
    skipped: ReadonlySet<string>;
}

const initialPass = (key: string, rows: readonly FoldedRow[]): PassState => ({
    following: null,
    key,
    leaving: null,
    positions: new Map(rows.map((row, index) => [row.id, index + 1])),
    skipped: new Set<string>(),
});

function activeOf(rows: readonly FoldedRow[], activeId: string | undefined, pass: PassState) {
    const found = rows.find((row) => row.id === activeId);
    if (found !== undefined) {
        return found;
    }
    const { following } = pass;
    if (following !== null && following.from === activeId) {
        return following.to === undefined ? undefined : rows.find((row) => row.id === following.to);
    }
    return rows.find((row) => !pass.skipped.has(row.id));
}

const reducedMotion = () =>
    typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export interface ReviewQueueProps {
    activeId: string | undefined;
    dirty: boolean;
    kind: QueueKind;
    onCategorize: (row: FoldedRow, categoryId: string) => void;
    onDirtyChange: (changed: boolean) => void;
    onExit: () => void;
    onReview: (id: string, draft?: EntryDraft) => boolean;
    onSelect: (id: string) => void;
    passKey: string;
    prepare?: () => { draft?: EntryDraft } | null;
    rows: readonly FoldedRow[];
}

function positionOf(
    active: FoldedRow | undefined,
    activeIndex: number,
    pass: PassState,
    leaving: PassState["leaving"]
) {
    if (active !== undefined) {
        return pass.positions.get(active.id) ?? activeIndex + 1;
    }
    if (leaving !== null) {
        return pass.positions.get(leaving.row.id) ?? pass.positions.size;
    }
    return 0;
}

/** One pass over a review or uncategorized queue: fixed positions, skipped entries and the next stop. */
export function useReviewQueue({
    activeId,
    dirty,
    kind,
    onCategorize,
    onDirtyChange,
    onExit,
    onReview,
    onSelect,
    passKey,
    prepare,
    rows,
}: ReviewQueueProps) {
    const words = useIntlayer("dashboard-review-desk");
    const timers = useTimers();
    const [pending, setPending] = useState<(() => void) | null>(null);
    const [passState, setPassState] = useState<PassState>(() => initialPass(passKey, rows));
    const allowed = useRef(false);
    const leaveToken = useRef(0);
    const leaveTimer = useRef<(() => void) | null>(null);
    const blocker = useBlocker({
        disabled: !dirty,
        shouldBlockFn: () => !allowed.current,
        withResolver: true,
    });

    let pass = passState.key === passKey ? passState : initialPass(passKey, rows);
    if (passState.key !== passKey) {
        setPassState(pass);
    }
    const arrivals = rows.filter((row) => !pass.positions.has(row.id));
    if (arrivals.length > 0) {
        const positions = new Map(pass.positions);
        for (const row of arrivals) {
            positions.set(row.id, positions.size + 1);
        }
        pass = { ...pass, positions };
        setPassState(pass);
    }

    const active = activeOf(rows, activeId, pass);
    const activeIndex = active === undefined ? -1 : rows.findIndex((row) => row.id === active.id);
    useOnChange([active?.id], () => {
        allowed.current = false;
        onDirtyChange(false);
        return undefined;
    });
    useOnChange([activeId], () => {
        setPassState((current) => (current.following === null ? current : { ...current, following: null }));
        return undefined;
    });
    const busy = pending !== null || blocker.status === "blocked";
    const navigate = (action: () => void) => {
        if (busy) {
            return;
        }
        if (dirty) {
            setPending(() => action);
        } else {
            action();
        }
    };
    const dismiss = () => {
        setPending(null);
        if (blocker.status === "blocked") {
            blocker.reset();
        }
    };
    const discard = () => {
        allowed.current = true;
        onDirtyChange(false);
        setPending(null);
        if (blocker.status === "blocked") {
            blocker.proceed();
        } else {
            pending?.();
        }
    };
    const clearLeaving = (token: number) => {
        leaveTimer.current?.();
        leaveTimer.current = null;
        setPassState((current) => (current.leaving?.token === token ? { ...current, leaving: null } : current));
    };
    const armRelease = (token: number, ms: number) => {
        leaveTimer.current?.();
        leaveTimer.current = timers.after(ms, () => {
            setPassState((current) => (current.leaving?.token === token ? { ...current, leaving: null } : current));
        });
    };
    const markLeaving = (row: FoldedRow, next: string | undefined) => {
        leaveToken.current += 1;
        const token = leaveToken.current;
        leaveTimer.current?.();
        const following = { from: row.id, to: next };
        if (reducedMotion()) {
            flushSync(() => setPassState((current) => ({ ...current, following, leaving: null })));
            return token;
        }
        // The write shows the row gone in the same task. Commit the leaving mark first so the row it takes away is
        // still the mounted node, measured where it stands before the rows below slide into its place.
        flushSync(() => setPassState((current) => ({ ...current, following, leaving: { row, token } })));
        // A hidden tab never runs the transition at all; this backstop releases the row anyway.
        armRelease(token, 2000);
        return token;
    };
    // The commit after a review can land hundreds of ms late, so the short release counts from the transition's start.
    const leaveStarted = (token: number) => {
        armRelease(token, 400);
    };
    const advanceFrom = (next: string | undefined) => {
        if (next !== undefined) {
            onSelect(next);
        }
    };
    const leave = () => navigate(onExit);
    const goTo = (id: string) => {
        if (id === active?.id) {
            return;
        }
        navigate(() => {
            onSelect(id);
        });
    };
    const stepTo = (id: string | undefined) => {
        if (id !== undefined) {
            goTo(id);
        }
    };
    const next = () => stepTo(active && nextOf(rows, pass.skipped, active.id));
    const previous = () => stepTo(active && before(rows, pass.skipped, active.id));
    const skip = () => {
        if (active === undefined || busy) {
            return;
        }
        navigate(() => {
            const skipped = new Set(pass.skipped).add(active.id);
            const nextId = nextOf(rows, skipped, active.id);
            setPassState((current) => ({ ...current, skipped }));
            advanceFrom(nextId);
        });
    };
    const review = () => {
        if (active === undefined || busy) {
            return;
        }
        const prepared = prepare ? prepare() : {};
        if (!prepared) {
            return;
        }
        // The write updates the ledger synchronously, so the row must already be marked as leaving in that render:
        // otherwise the list drops it before the transition has something to animate.
        const nextId = nextOf(rows, pass.skipped, active.id);
        const token = markLeaving(active, nextId);
        if (!onReview(active.id, prepared.draft)) {
            setPassState((current) => ({ ...current, following: null }));
            clearLeaving(token);
            return;
        }
        allowed.current = true;
        onDirtyChange(false);
        advanceFrom(nextId);
    };
    const categorize = (categoryId: string) => {
        if (active === undefined || busy || kind !== "uncategorized") {
            return;
        }
        const nextId = nextOf(rows, pass.skipped, active.id);
        markLeaving(active, nextId);
        onCategorize(active, categoryId);
        allowed.current = true;
        onDirtyChange(false);
        advanceFrom(nextId);
    };
    const categoryCreated = () => {
        if (active === undefined || busy || kind !== "uncategorized") {
            return;
        }
        const nextId = nextOf(rows, pass.skipped, active.id);
        markLeaving(active, nextId);
        allowed.current = true;
        onDirtyChange(false);
        advanceFrom(nextId);
    };
    /** The answer is already saved, so the row leaves whatever else happened to the queue meanwhile. */
    const answered = (rowId: string, commit: () => void) => {
        if (active?.id !== rowId) {
            commit();
            return;
        }
        const nextId = nextOf(rows, pass.skipped, rowId);
        markLeaving(active, nextId);
        commit();
        allowed.current = true;
        onDirtyChange(false);
        advanceFrom(nextId);
    };
    const reviewSkipped = () => {
        const first = rows.find((row) => pass.skipped.has(row.id));
        if (first === undefined) {
            return;
        }
        setPassState((current) => ({ ...current, skipped: new Set<string>() }));
        onSelect(first.id);
    };

    const { leaving } = pass;
    const done =
        leaving === null &&
        (active === undefined || (rows.length > 0 && rows.every((row) => pass.skipped.has(row.id))));
    const displayRows =
        leaving !== null && !rows.some((row) => row.id === leaving.row.id)
            ? [...rows, leaving.row].toSorted(
                  (left, right) => (pass.positions.get(left.id) ?? 0) - (pass.positions.get(right.id) ?? 0)
              )
            : rows;
    const position = positionOf(active, activeIndex, pass, leaving);

    return {
        active,
        answered,
        busy,
        categorize,
        categoryCreated,
        clearLeaving,
        leaveStarted,
        confirm: (
            <ConfirmDialog
                action={words.discard}
                body={words.discardBody}
                cancel={words.keepEditing}
                onAction={discard}
                onOpenChange={(open) => {
                    if (!open) {
                        dismiss();
                    }
                }}
                open={busy}
                title={words.discardTitle}
            />
        ),
        displayRows,
        done,
        empty: rows.length === 0,
        goTo,
        leave,
        leavingId: leaving?.row.id ?? null,
        leavingToken: leaving?.token ?? null,
        next,
        position,
        previous,
        review,
        reviewSkipped,
        skip,
        skippedCount: rows.filter((row) => pass.skipped.has(row.id)).length,
        total: pass.positions.size,
    };
}

export type ReviewQueue = ReturnType<typeof useReviewQueue>;

/** J/K/Escape mount only while the docked queue is stepping, so they never sit registered beside the list keys. */
export function QueueKeys({ enabled, queue }: { enabled: boolean; queue: ReviewQueue }) {
    return enabled && !queue.done ? <QueueHotkeys queue={queue} /> : null;
}

function QueueHotkeys({ queue }: { queue: ReviewQueue }) {
    const close = useHandler(queue.leave);
    const next = useHandler(queue.next);
    const previous = useHandler(queue.previous);
    useHotkeys(
        [
            { callback: close, hotkey: "Escape" },
            { callback: next, hotkey: "J" },
            { callback: previous, hotkey: "K" },
        ],
        { ignoreDefaultPrevented: true }
    );
    return null;
}
