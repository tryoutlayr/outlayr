import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { useEventListener, useOnChange } from "@outlayr/shared/lifecycle";
import { useBlocker } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { MerchantTile } from "@/components/ledger/tiles";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { IconButton } from "@/components/ui/icon-button";
import { editableDoc } from "@/lib/bulk-writes";
import type { EntryDraft } from "@/lib/entry-writes";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { useDateFormat } from "../home/format";
import { figureOf } from "../home/rows";
import type { FoldedRow } from "../home/rows";
import { EntryEditor } from "./entry-form";
import type { ReviewEditor } from "./entry-form";
import { ReviewEvidence } from "./review-evidence";
import { ReviewList } from "./review-list";
import type { LedgerList } from "./use-ledger-list";

const TYPING =
    "input, textarea, select, [contenteditable=true], [role=listbox], [role=menu], [role=dialog], [role=alertdialog]";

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

function useReviewQueue({ activeId, dirty, onDirtyChange, onExit, onReview, onSelect, rows }: ReviewDeskProps) {
    const [skipped, setSkipped] = useState<ReadonlySet<string>>(() => new Set());
    const [step, setStep] = useState<"next" | "prev" | undefined>(undefined);
    const [pending, setPending] = useState<(() => void) | null>(null);
    const editor = useRef<ReviewEditor | null>(null);
    const allowed = useRef(false);
    const words = useIntlayer("dashboard-review-desk");
    const blocker = useBlocker({
        disabled: !dirty,
        shouldBlockFn: () => !allowed.current,
        withResolver: true,
    });
    const [positions, setPositions] = useState(() => new Map(rows.map((row, index) => [row.id, index + 1])));
    const arrivals = rows.filter((row) => !positions.has(row.id));
    if (arrivals.length > 0) {
        const updated = new Map(positions);
        for (const row of arrivals) {
            updated.set(row.id, updated.size + 1);
        }
        setPositions(updated);
    }
    const active = rows.find((row) => row.id === activeId) ?? rows.find((row) => !skipped.has(row.id));
    const activeIndex = active === undefined ? -1 : rows.findIndex((row) => row.id === active.id);
    useOnChange([active?.id], () => {
        allowed.current = false;
        onDirtyChange(false);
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
    const leave = () => navigate(onExit);
    const goTo = (id: string) => {
        if (id === active?.id) {
            return;
        }
        navigate(() => {
            const at = rows.findIndex((row) => row.id === id);
            setStep(at > activeIndex ? "next" : "prev");
            onSelect(id);
        });
    };
    const skip = () => {
        if (active === undefined) {
            return;
        }
        navigate(() => {
            const next = new Set(skipped).add(active.id);
            setSkipped(next);
            setStep("next");
            const following = nextOf(rows, next, active.id);
            if (following !== undefined) {
                onSelect(following);
            }
        });
    };
    const review = () => {
        if (!active || busy) {
            return;
        }
        const prepared = editor.current ? editor.current.prepare() : {};
        if (!prepared || !onReview(active.id, prepared.draft)) {
            return;
        }
        allowed.current = true;
        onDirtyChange(false);
        setStep("next");
        const following = nextOf(rows, skipped, active.id);
        if (following !== undefined) {
            onSelect(following);
        }
    };

    useEventListener(
        (listener) => {
            document.addEventListener("keydown", listener);
            return () => document.removeEventListener("keydown", listener);
        },
        (event: KeyboardEvent) => {
            // Esc in the editor's own field leaves the desk, as it closes the entry sheet's fields.
            const fieldEscape =
                event.key === "Escape" &&
                event.target instanceof Element &&
                event.target.matches("input, textarea, select") &&
                event.target.closest("[data-review-desk]") !== null;
            if (
                event.defaultPrevented ||
                event.isComposing ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                (!fieldEscape && event.target instanceof Element && event.target.closest(TYPING))
            ) {
                return;
            }
            if (event.key === "Escape") {
                event.preventDefault();
                leave();
                return;
            }
            if (active === undefined || skipped.size === rows.length) {
                return;
            }
            if (event.key === "j") {
                const id = nextOf(rows, skipped, active.id);
                if (id !== undefined) {
                    event.preventDefault();
                    goTo(id);
                }
            } else if (event.key === "k") {
                const id = before(rows, skipped, active.id);
                if (id !== undefined) {
                    event.preventDefault();
                    goTo(id);
                }
            }
        }
    );

    return {
        active,
        position: active ? (positions.get(active.id) ?? activeIndex + 1) : 0,
        total: positions.size,
        confirm: (
            <ConfirmDialog
                title={words.discardTitle}
                body={words.discardBody}
                action={words.discard}
                cancel={words.keepEditing}
                onAction={discard}
                open={busy}
                onOpenChange={(open) => {
                    if (!open) {
                        dismiss();
                    }
                }}
            />
        ),
        busy,
        editor,
        goTo,
        leave,
        review,
        skip,
        skipped,
        skippedCount: rows.filter((row) => skipped.has(row.id)).length,
        step,
    };
}

function ReadRow({ children, label }: { children: ReactNode; label: ReactNode }) {
    return (
        <div className="border-border text-app-body flex min-h-11 items-center justify-between gap-3 border-b py-2">
            <span className="text-muted-foreground shrink-0">{label}</span>
            <span className="min-w-0 text-end font-medium wrap-anywhere">{children}</span>
        </div>
    );
}

/** Entries the write layer will not edit here, such as a fee or a plan charge, still read in full. */
function ReviewSummary({ list, name, row }: { list: LedgerList; name: string; row: FoldedRow }) {
    const { ledger } = useDashboard();
    const { detail, kind } = useIntlayer("dashboard-transactions");
    const { columns } = useIntlayer("dashboard-ledger");
    const { money } = useDisplayFormat();
    const date = useDateFormat();
    const raw = list.catalog.transaction(row.id);
    const figure = figureOf(ledger, row);
    const amount = money("income" in row && row.income ? figure.amount : -figure.amount, ledger.currency, "always");
    if (!("income" in row)) {
        return (
            <div className="flex items-center justify-between gap-3 pb-2">
                <span className="min-w-0 truncate font-semibold">{name}</span>
                <span className="shrink-0 font-mono font-semibold tabular-nums">{amount}</span>
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-3 pb-2">
            <div className="flex items-center gap-3">
                <MerchantTile imageUrl={photoSrc(raw?.imageKey)} name={name} size="xl" />
                <span className="min-w-0 flex-1">
                    <span className="text-app-title block truncate font-semibold">{name}</span>
                    <span className="text-muted-foreground text-app-label block">
                        {row.income ? kind.income : kind.expense}
                    </span>
                </span>
                <span
                    className={`shrink-0 font-mono font-semibold tabular-nums ${row.income ? "text-app-income" : "text-app-spend"}`}
                >
                    {amount}
                </span>
            </div>
            <div>
                <ReadRow label={columns.category}>{row.feeFor === null ? list.names.category(row.topId) : ""}</ReadRow>
                <ReadRow label={columns.account}>{list.names.account(row.accountId)}</ReadRow>
                <ReadRow label={columns.date}>{date.day(row.day)}</ReadRow>
                {raw?.details ? <ReadRow label={detail.note}>{raw.details}</ReadRow> : null}
            </div>
        </div>
    );
}

function QueueDone({ empty, onExit, skipped }: { empty: boolean; onExit: () => void; skipped: number }) {
    const words = useIntlayer("dashboard-review-desk");
    return (
        <div
            aria-live="polite"
            className="flex min-h-64 flex-col items-center justify-center gap-3 px-6 py-16 text-center"
        >
            <h2 className="text-app-title font-semibold">{empty ? words.done.emptyTitle : words.done.skippedTitle}</h2>
            <p className="text-app-label text-muted-foreground max-w-sm">
                {empty ? words.done.emptyLine : words.done.skippedLine({ count: String(skipped) })}
            </p>
            <Button onClick={onExit} variant="outline">
                {words.done.back}
            </Button>
        </div>
    );
}

function DeskHeading({
    busy,
    next,
    onClose,
    onStep,
    position,
    previous,
}: {
    busy: boolean;
    next: string | undefined;
    onClose: () => void;
    onStep: (id: string) => void;
    position: ReactNode;
    previous: string | undefined;
}) {
    const { detail } = useIntlayer("dashboard-transactions");
    const step = (id: string | undefined, icon: typeof ArrowUp01Icon, label: string) => (
        <IconButton
            disabled={busy || id === undefined}
            icon={icon}
            label={label}
            onClick={() => {
                if (id !== undefined) {
                    onStep(id);
                }
            }}
            size="sm"
        />
    );
    return (
        <span className="ms-auto flex shrink-0 items-center gap-1">
            <output
                aria-live="polite"
                className="text-muted-foreground text-app-caption min-w-0 font-mono tabular-nums"
            >
                {position}
            </output>
            {step(previous, ArrowUp01Icon, detail.previous.value)}
            {step(next, ArrowDown01Icon, detail.next.value)}
            <IconButton icon={Cancel01Icon} label={detail.hints.close.value} onClick={onClose} size="sm" />
        </span>
    );
}

function ReviewFooter({
    busy,
    dirty,
    list,
    next,
    onNext,
    onReview,
    onSkip,
}: {
    busy: boolean;
    dirty: boolean;
    list: LedgerList;
    next: FoldedRow | undefined;
    onNext: (id: string) => void;
    onReview: () => void;
    onSkip: () => void;
}) {
    const { ledger } = useDashboard();
    const words = useIntlayer("dashboard-review-desk");
    const { money } = useDisplayFormat();
    const figure = next === undefined ? null : figureOf(ledger, next);
    const entry = next !== undefined && !("fromId" in next) ? next : null;
    return (
        <div className="border-border bg-card sticky bottom-0 z-10 flex flex-col gap-2 border-t px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
            {next === undefined || figure === null ? (
                <span className="text-muted-foreground text-app-label">{words.lastOne}</span>
            ) : (
                <button
                    className="hover:bg-app-hover focus-visible:ring-ring rounded-app-sm -mx-2 flex min-h-9 flex-wrap items-center gap-x-2 gap-y-1 px-2 text-start outline-none focus-visible:ring-2"
                    onClick={() => onNext(next.id)}
                    type="button"
                >
                    <span className="text-muted-foreground text-app-label shrink-0">{words.upNext}</span>
                    <span className="min-w-0 flex-1 basis-28 truncate font-medium">{list.names.merchant(next)}</span>
                    <span
                        className={`ms-auto max-w-full overflow-x-auto font-mono whitespace-nowrap tabular-nums ${entry?.income ? "text-app-income" : "text-app-spend"}`}
                    >
                        {money(entry?.income ? figure.amount : -figure.amount, ledger.currency, "always")}
                    </span>
                </button>
            )}
            <p className="text-muted-foreground text-app-label">{dirty ? words.noteDirty : words.noteClean}</p>
            <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)] gap-2 max-sm:*:h-auto max-sm:*:min-h-11 max-sm:*:whitespace-normal">
                <Button disabled={busy} onClick={onSkip} variant="outline">
                    {words.skip}
                </Button>
                <Button aria-busy={busy} disabled={busy} onClick={onReview}>
                    {dirty ? words.saveNext : words.reviewNext}
                </Button>
            </div>
        </div>
    );
}

export interface ReviewDeskProps {
    activeId: string | undefined;
    list: LedgerList;
    onExit: () => void;
    dirty: boolean;
    onDirtyChange: (changed: boolean) => void;
    onReview: (id: string, draft?: EntryDraft) => boolean;
    onSelect: (id: string) => void;
    rows: readonly FoldedRow[];
}

/**
 * One queue entry at a time: the list, the editor and the receipt it should match. The screen keeps its filters
 * above this and owns the deep link, so leaving returns to the list it came from.
 */
export function ReviewDesk(props: ReviewDeskProps) {
    const { dirty, list, onDirtyChange, onExit, rows } = props;
    const { ledger } = useDashboard();
    const { columns } = useIntlayer("dashboard-ledger");
    const words = useIntlayer("dashboard-review-desk");
    const { locale } = useLocale();
    const { active, position, total, confirm, busy, editor, goTo, leave, review, skip, skipped, skippedCount, step } =
        useReviewQueue(props);

    if (active === undefined || (rows.length > 0 && skippedCount === rows.length)) {
        return (
            <div data-review-desk>
                <QueueDone empty={rows.length === 0} onExit={onExit} skipped={skippedCount} />
            </div>
        );
    }

    const raw = list.catalog.transaction(active.id);
    const entry = "fromId" in active ? null : active;
    const doc = entry === null ? undefined : editableDoc(ledger.books, active.id);
    const name = list.names.merchant(active);
    const imageUrl = photoSrc(raw?.imageKey);
    const followingId = nextOf(rows, skipped, active.id);
    const following = followingId === undefined ? undefined : rows.find((row) => row.id === followingId);
    const evidence = (
        <ReviewEvidence
            amount={doc?.amount ?? raw?.amount ?? active.amount}
            currency={doc?.currency ?? raw?.currency ?? ledger.currency}
            day={active.day}
            entryId={active.id}
            dirty={dirty}
            merchant={name}
            receiptText={doc?.receipt ?? raw?.receipt}
        />
    );
    const tags = list.tagsOf(active.id);
    const labels =
        tags.length > 0 ? (
            <div className="border-border text-app-body flex min-h-11 w-full items-center gap-3 border-b py-2">
                <span className="text-muted-foreground w-24 shrink-0 text-left">{columns.tags}</span>
                <div className="flex min-w-0 flex-1 justify-end">
                    <span className="text-end wrap-anywhere">{tags.map((tag) => `#${tag.name}`).join(" ")}</span>
                </div>
            </div>
        ) : null;
    const inspector = (
        <div className="flex min-h-0 flex-1 flex-col">
            <div
                className={`min-h-0 flex-1 px-4 py-3 ${step === undefined ? "" : "app-step-in"}`}
                data-step={step}
                key={active.id}
            >
                {doc && entry ? (
                    <EntryEditor
                        autoAmountFocus={false}
                        doc={doc}
                        handleRef={editor}
                        imageUrl={imageUrl}
                        onDirtyChange={onDirtyChange}
                    >
                        {labels}
                    </EntryEditor>
                ) : (
                    <ReviewSummary list={list} name={name} row={active} />
                )}
            </div>
            <ReviewFooter
                busy={busy}
                dirty={dirty}
                list={list}
                next={following}
                onNext={goTo}
                onReview={review}
                onSkip={skip}
            />
        </div>
    );

    return (
        <div
            className="grid min-w-0 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)] xl:items-start"
            data-review-desk
        >
            {confirm}
            <div className="flex min-w-0 flex-col gap-4">
                <section className="rounded-app-lg bg-card flex min-w-0 flex-col border">
                    <header className="flex min-h-11 flex-wrap items-center gap-2 border-b px-4 py-1">
                        <h2 className="text-app-title min-w-0 truncate font-semibold">{words.title}</h2>
                        <span className="text-muted-foreground text-app-caption font-mono tabular-nums">
                            {total.toLocaleString(locale)}
                        </span>
                    </header>
                    <ReviewList
                        activeId={active.id}
                        list={list}
                        onSelect={(id) => {
                            if (!busy) {
                                goTo(id);
                            }
                        }}
                        rows={rows}
                        skipped={skipped}
                    />
                </section>
                {doc ? (
                    <section className="rounded-app-lg bg-card flex min-w-0 flex-col border">
                        <header className="flex min-h-11 flex-wrap items-center gap-2 border-b px-4 py-1">
                            <h2 className="text-app-title min-w-0 truncate font-semibold">{words.originalTitle}</h2>
                        </header>
                        <div className="px-4 pt-3">
                            <ReviewSummary list={list} name={name} row={active} />
                        </div>
                    </section>
                ) : null}
                {evidence}
            </div>
            <section className="rounded-app-lg bg-card flex min-w-0 flex-col border max-xl:order-first">
                <header className="flex min-h-11 flex-wrap items-center gap-2 border-b px-4 py-1">
                    <h2 className="text-app-title min-w-0 truncate font-semibold">{words.entryTitle}</h2>
                    <DeskHeading
                        busy={busy}
                        next={followingId}
                        onClose={leave}
                        onStep={goTo}
                        position={words.position({
                            at: position.toLocaleString(locale),
                            total: total.toLocaleString(locale),
                        })}
                        previous={before(rows, skipped, active.id)}
                    />
                </header>
                {inspector}
            </section>
        </div>
    );
}
