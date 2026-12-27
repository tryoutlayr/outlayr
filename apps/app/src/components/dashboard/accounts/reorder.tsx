import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import { useLayoutMirror, useOnUnmount, useTimers } from "@outlayr/shared/lifecycle";
import { Link, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { useDateFormat } from "@/components/dashboard/home/format";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { StatusBars } from "@/components/dashboard/shell/status-bars";
import { AccountTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { SwapText } from "@/components/ui/swap-text";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { reorderedAccounts } from "@/lib/account-writes";
import { currencyOptionsFor } from "@/lib/currency-pick";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { viewTransition } from "@/lib/motion";
import { reflow } from "@/lib/reflow";
import { createSpring } from "@/lib/spring";
import { cn } from "@/lib/utils";

import { DetailRow } from "../detail-row";
import { useAccountFlows } from "./flows";
import { Glyph } from "./glyph";
import { accountRows, checkTextOf, groupRows, sortRows } from "./model";
import type { AccountRow, AccountSort } from "./model";
import { AccountMoney } from "./money";
import { SectionHead } from "./parts";

const SORTS = ["balance", "order"] as const satisfies readonly AccountSort[];
const moved = (ids: readonly string[], id: string, to: number) => {
    const rest = ids.filter((each) => each !== id);
    return [...rest.slice(0, to), id, ...rest.slice(to)];
};

interface Slot {
    el: HTMLElement;
    /** Where the list lays the row out, and where it is drawn on its way there. */
    rest: number;
    spring: ReturnType<typeof createSpring<"top">>;
    top: number;
}

function draw({ el, rest, top }: Slot) {
    el.style.transform = top === rest ? "" : `translateY(${top - rest}px)`;
}

function slotOf(el: HTMLElement) {
    const top = el.offsetTop;
    const slot: Slot = {
        el,
        rest: top,
        spring: createSpring({ top }, "settle", (frame) => {
            slot.top = frame.top;
            draw(slot);
        }),
        top,
    };
    return slot;
}

function SortTabs({ onPick, value }: { onPick: (sort: AccountSort) => void; value: AccountSort }) {
    const { flows } = useIntlayer("dashboard-accounts");
    return (
        <Tabs
            className="gap-0"
            onValueChange={(next) => {
                const picked = SORTS.find((each) => each === next);
                if (picked) {
                    onPick(picked);
                }
            }}
            value={value}
        >
            <TabsList className="bg-app-rail rounded-app-sm h-8 p-0.75" indicatorClassName="rounded-app-xs">
                {SORTS.map((each) => (
                    <TabsTrigger
                        className="text-app-label rounded-app-xs flex-none px-3 font-medium shadow-none"
                        key={each}
                        value={each}
                    >
                        {each === "balance" ? flows.balance : flows.myOrder}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
    );
}

function Rows({ onMove, rows }: { onMove: (id: string, to: number) => void; rows: readonly AccountRow[] }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const timers = useTimers();
    const list = useRef<HTMLDivElement>(null);
    const nodes = useRef(new Map<string, HTMLDivElement>());
    const slots = useRef(new Map<string, Slot>());
    const drag = useRef<{ id: string; pointerY: number; visualTop: number } | null>(null);
    const [dragging, setDragging] = useState<string | null>(null);
    const [focused, setFocused] = useState<string | null>(null);
    const [announced, setAnnounced] = useState("");
    const orderKey = rows.map((row) => row.id).join(",");

    useLayoutMirror([orderKey], () => {
        for (const row of rows) {
            const el = nodes.current.get(row.id);
            if (!el) {
                continue;
            }
            const rest = el.offsetTop;
            const kept = slots.current.get(row.id);
            if (kept?.el !== el) {
                kept?.spring.stop();
                slots.current.set(row.id, slotOf(el));
                continue;
            }
            kept.rest = rest;
            const active = drag.current;
            if (active?.id === row.id) {
                kept.spring.jump({ top: active.visualTop });
            } else {
                draw(kept);
                kept.spring.to({ top: rest });
            }
        }
    });

    useOnUnmount(() => {
        for (const { spring } of slots.current.values()) {
            spring.stop();
        }
    });

    const startDrag = (event: PointerEvent, id: string) => {
        if (event.pointerType === "mouse" && event.button !== 0) {
            return;
        }
        const slot = slots.current.get(id);
        if (!slot) {
            return;
        }
        slot.spring.stop();
        drag.current = { id, pointerY: event.clientY, visualTop: slot.top };
        event.currentTarget.setPointerCapture(event.pointerId);
        setDragging(id);
    };
    const onDrag = (event: PointerEvent, id: string) => {
        const active = drag.current;
        if (active?.id !== id) {
            return;
        }
        active.visualTop += event.clientY - active.pointerY;
        active.pointerY = event.clientY;
        const listEl = list.current;
        if (!listEl) {
            return;
        }
        slots.current.get(id)?.spring.jump({ top: active.visualTop });
        const pointer = event.clientY - listEl.getBoundingClientRect().top;
        const places = [...listEl.children].filter((each): each is HTMLElement => each instanceof HTMLElement);
        const to = places.filter((each) => each.offsetTop + each.offsetHeight / 2 < pointer).length;
        const from = rows.findIndex((row) => row.id === id);
        // The dragged row counts as a slot above the pointer once it has moved past its own middle.
        const next = to > from ? to - 1 : to;
        if (next !== from && rows[next]) {
            onMove(id, next);
            setAnnounced(
                flows.reorderMoved({ name: rows.find((row) => row.id === id)?.name ?? "", position: next + 1 }).value
            );
        }
    };
    const finishDrag = () => {
        const active = drag.current;
        if (!active) {
            return;
        }
        drag.current = null;
        setDragging(null);
        const slot = slots.current.get(active.id);
        slot?.spring.to({ top: slot.rest });
    };
    const onKey = (event: KeyboardEvent, id: string, name: string, index: number) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step === undefined) {
            return;
        }
        event.preventDefault();
        const to = index + step;
        if (to >= 0 && to < rows.length) {
            const handle = event.currentTarget;
            onMove(id, to);
            setAnnounced(flows.reorderMoved({ name, position: to + 1 }).value);
            // React moves the row's node to reorder it, and the browser drops focus from a moved node.
            timers.frame(() => handle instanceof HTMLElement && handle.focus());
        }
    };

    return (
        <>
            <div className="relative" ref={list}>
                {rows.map((row, index) => {
                    const lifted = dragging === row.id;
                    const raised = lifted || focused === row.id;
                    return (
                        <div
                            className={cn(
                                "flex min-h-14 items-center gap-2 border-b px-2 py-2 sm:gap-3",
                                raised &&
                                    "bg-app-group ring-app-rule rounded-app-sm relative z-10 border-b-transparent shadow-(--shadow-app-panel) ring-1"
                            )}
                            key={row.id}
                            ref={(node) => {
                                if (node) {
                                    nodes.current.set(row.id, node);
                                } else {
                                    nodes.current.delete(row.id);
                                }
                            }}
                        >
                            <Button
                                aria-label={flows.reorderMove({ name: row.name }).value}
                                className={cn(
                                    "rounded-app-xs -mx-0.5 size-6 cursor-grab touch-none",
                                    raised
                                        ? "text-app-tint hover:text-app-tint hover:bg-transparent"
                                        : "text-muted-foreground hover:bg-app-hover"
                                )}
                                onBlur={() => setFocused((current) => (current === row.id ? null : current))}
                                onFocus={(event) => {
                                    if (event.currentTarget.matches(":focus-visible")) {
                                        setFocused(row.id);
                                    }
                                }}
                                onKeyDown={(event) => onKey(event, row.id, row.name, index)}
                                onLostPointerCapture={finishDrag}
                                onPointerCancel={finishDrag}
                                onPointerDown={(event) => startDrag(event, row.id)}
                                onPointerMove={(event) => onDrag(event, row.id)}
                                onPointerUp={finishDrag}
                                size="icon-sm"
                                variant="ghost"
                            >
                                <Glyph icon={DragDropVerticalIcon} size={18} strokeWidth={2.5} />
                            </Button>
                            <span className="text-muted-foreground text-app-caption w-5 shrink-0 text-end font-mono tabular-nums">
                                {index + 1}
                            </span>
                            <AccountTile account={row.look} size="lg" />
                            <span className="text-app-body min-w-0 flex-1 truncate font-[550]" title={row.name}>
                                {row.name}
                            </span>
                            <span className="text-muted-foreground text-app-caption shrink-0 font-mono font-normal tabular-nums">
                                {row.currency}
                            </span>
                            <span
                                className={cn(
                                    "text-app-label max-w-[55%] shrink-0 overflow-x-auto overflow-y-hidden font-mono font-medium whitespace-nowrap tabular-nums",
                                    row.kind === "liability" && "text-app-spend"
                                )}
                            >
                                <AccountMoney align="end" amount={row.balance} currency={row.currency} />
                            </span>
                        </div>
                    );
                })}
            </div>
            <output aria-atomic="true" aria-live="polite" className="sr-only">
                {announced}
            </output>
        </>
    );
}

function Group({
    empty,
    onMove,
    rows,
    title,
}: {
    empty?: ReactNode;
    onMove: (id: string, to: number) => void;
    rows: readonly AccountRow[];
    title: ReactNode;
}) {
    if (rows.length === 0 && empty === undefined) {
        return null;
    }
    return (
        <section className="min-w-0">
            <SectionHead count={rows.length} title={title} />
            {rows.length === 0 ? empty : <Rows onMove={onMove} rows={rows} />}
        </section>
    );
}

function CheckDate({ row }: { row: AccountRow }) {
    const { ledger } = useDashboard();
    const { detail } = useIntlayer("dashboard-accounts");
    const copy = useIntlayer("dashboard-accounts").books;
    const { open } = useAccountFlows();
    const date = useDateFormat();
    const { check, never, text } = checkTextOf(row.checkedAt, ledger, date, copy);
    return (
        <SwapText
            className="[&>span]:inline-flex [&>span]:items-center [&>span]:gap-1.5"
            swapKey={`${check ? "stale" : "fresh"}-${text}`}
        >
            <span
                className={cn(
                    "text-muted-foreground text-app-caption inline-flex min-w-0 items-center gap-1.5 font-mono whitespace-nowrap",
                    check && "text-app-warn",
                    never && "font-sans"
                )}
            >
                <Glyph className="shrink-0" icon={check ? Clock01Icon : Tick02Icon} size={13} />
                <span>{text}</span>
            </span>
            {check ? (
                <button
                    className="text-app-tint text-app-label hover:bg-app-hover rounded-app-xs -my-0.5 cursor-pointer px-1.5 py-0 font-[550] focus-visible:outline-offset-1"
                    onClick={(event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        open({ accountId: row.id, kind: "check" });
                    }}
                    type="button"
                >
                    {detail.check}
                </button>
            ) : null}
        </SwapText>
    );
}

/** Drafts the order here and writes only on Save order; Cancel leaves the ledger untouched. */
export function ReorderAccounts() {
    const { ledger, overview } = useDashboard();
    const { detail, flows, list, table } = useIntlayer("dashboard-accounts");
    const { locale } = useLocale();
    const { open, sort: saveSort } = useAccountFlows();
    const committer = useLedgerCommitter();
    const navigate = useNavigate();
    // Both stay unset until the first change: a reload paints the local copy, and sync may still move rows under it.
    const [pickedSort, setSort] = useState<AccountSort | null>(null);
    const [movedIds, setDraft] = useState<readonly string[] | null>(null);
    const all = accountRows(ledger, overview);
    // Opening Reorder means arranging by hand, so it starts on My order whatever the list uses.
    const sort = pickedSort ?? "order";
    const drafted = new Set(movedIds);
    // Accounts created here or arriving by sync after the first move join at the end.
    const draft = movedIds
        ? [...movedIds, ...all.map((row) => row.id).filter((id) => !drafted.has(id))]
        : all.map((row) => row.id);

    const byId = new Map(all.map((row) => [row.id, row]));
    const ordered = draft.flatMap((id) => byId.get(id) ?? []);
    const { assets, cards } = groupRows(sortRows(ordered, sort));

    const moveIn = (group: readonly AccountRow[]) => (id: string, to: number) => {
        const ids = moved(
            group.map((row) => row.id),
            id,
            to
        );
        const inGroup = new Set(ids);
        setSort("order");
        setDraft([
            ...ids,
            ...sortRows(ordered, sort)
                .map((row) => row.id)
                .filter((each) => !inGroup.has(each)),
        ]);
    };

    const done = () => {
        const openOnes = openAccounts(ledger.books);
        const opened = new Map(openOnes.map((row) => [row.localId, row]));
        const shelved = ledger.books.accounts.filter((row) => row.deletedAt === null && !opened.has(row.localId));
        const inGroups = groupRows(ordered);
        const chosen = [...inGroups.assets, ...inGroups.cards].flatMap((row) => opened.get(row.id) ?? []);
        const seen = new Set(chosen.map((row) => row.localId));
        const order = [...chosen, ...openOnes.filter((row) => !seen.has(row.localId)), ...shelved];
        if (sort === "order") {
            void committer.commit(reorderedAccounts(order, Date.now()), { failed: flows.reorderFailed.value });
        }
        saveSort(sort);
        void navigate({ to: "/accounts", viewTransition: viewTransition("push-left", { back: true }) });
    };

    const listed = [...assets, ...cards];
    const previewRows = listed.filter((row) => row.currency === ledger.currency);
    const mainTotal =
        roundMoney(
            previewRows.reduce((sum, row) => sum + row.balance, 0),
            decimalsFor(ledger.currency)
        ) || 0;
    const foreign = new Map<string, number>();
    for (const row of listed) {
        if (row.currency === ledger.currency) {
            continue;
        }
        foreign.set(
            row.currency,
            roundMoney((foreign.get(row.currency) ?? 0) + row.balance, decimalsFor(row.currency)) || 0
        );
    }
    const names = new Map(
        currencyOptionsFor([...foreign.keys()], locale).map((option) => [option.value, option.label])
    );
    const otherBooks = [...foreign]
        .map(([code, total]) => ({ code, name: names.get(code) ?? code, total }))
        .toSorted((a, b) => a.name.localeCompare(b.name, locale));

    return (
        <main className="app-page-in @container flex min-h-dvh min-w-0 flex-col px-4 pb-5 sm:px-6">
            <div className="border-b">
                <header className="flex min-h-16 flex-wrap items-center gap-x-2 gap-y-2 py-3">
                    <Link
                        className="text-muted-foreground hover:text-app-ink text-app-label rounded-app-xs inline-flex items-center gap-1 transition-colors focus-visible:outline-offset-2"
                        to="/accounts"
                        viewTransition={viewTransition("push-left", { back: true })}
                    >
                        <Glyph icon={ArrowLeft02Icon} size={16} />
                        {list.title}
                    </Link>
                    <h1 className="text-app-title ms-1 min-w-0 truncate font-semibold">{flows.reorderTitle}</h1>
                    <div className="ms-auto flex items-center gap-1">
                        <Button
                            nativeButton={false}
                            render={
                                <Link to="/accounts" viewTransition={viewTransition("push-left", { back: true })} />
                            }
                            variant="ghost"
                        >
                            {flows.cancel}
                        </Button>
                        <Button onClick={done}>{flows.reorderDone}</Button>
                    </div>
                </header>
                <StatusBars />
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 py-4">
                <SortTabs onPick={setSort} value={sort} />
                <div className="text-muted-foreground text-app-caption ms-auto flex items-center gap-1.5">
                    <span>{flows.moveWith}</span>
                    <KbdGroup>
                        <Kbd>↑</Kbd>
                        <Kbd>↓</Kbd>
                    </KbdGroup>
                </div>
            </div>
            <div className="grid min-w-0 flex-1 grid-cols-1 gap-y-7 @[48rem]:grid-cols-[minmax(0,62fr)_minmax(0,38fr)] @[48rem]:gap-y-0">
                <div className="flex min-w-0 flex-col gap-4 @[48rem]:pr-7">
                    <Group onMove={moveIn(assets)} rows={assets} title={list.title} />
                    <Group
                        empty={
                            <div className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 border-b py-2.5">
                                <span className="text-app-label text-muted-foreground">{table.none}</span>
                                <Button
                                    className="ms-auto"
                                    onClick={() => open({ kind: "create", type: "card" })}
                                    size="sm"
                                    variant="outline"
                                >
                                    <Glyph icon={Add01Icon} className="text-muted-foreground" size={16} />
                                    {flows.newCardTitle}
                                </Button>
                            </div>
                        }
                        onMove={moveIn(cards)}
                        rows={cards}
                        title={list.cards}
                    />
                </div>
                <div
                    ref={reflow}
                    className="flex min-w-0 flex-col gap-7 border-t pt-5 @[48rem]:border-t-0 @[48rem]:border-l @[48rem]:pt-0 @[48rem]:pl-7"
                >
                    <section className="min-w-0">
                        <SectionHead
                            right={
                                <span className="text-muted-foreground text-app-caption font-mono font-normal">
                                    {ledger.currency}
                                </span>
                            }
                            title={flows.orderPreview}
                        />
                        <div className="flex flex-col">
                            {previewRows.map((row) => (
                                <div
                                    className="flex min-h-14 items-center gap-2.5 border-b py-2"
                                    data-flow={row.id}
                                    key={row.id}
                                >
                                    <AccountTile account={row.look} size="lg" />
                                    <div className="min-w-0 flex-1">
                                        <div className="text-app-body truncate font-[550]" title={row.name}>
                                            {row.name}
                                        </div>
                                        <CheckDate row={row} />
                                    </div>
                                    <span
                                        className={cn(
                                            "text-app-label max-w-[55%] shrink-0 overflow-x-auto overflow-y-hidden font-mono font-medium whitespace-nowrap tabular-nums",
                                            row.kind === "liability" && "text-app-spend"
                                        )}
                                    >
                                        <AccountMoney align="end" amount={row.balance} currency={row.currency} />
                                    </span>
                                </div>
                            ))}
                            <div className="text-app-label flex min-h-12 items-center justify-between gap-3 border-b py-2.5">
                                <span className="font-semibold">{detail.bookTotal}</span>
                                <span className="font-mono font-semibold whitespace-nowrap tabular-nums">
                                    <AccountMoney align="end" amount={mainTotal} currency={ledger.currency} />
                                </span>
                            </div>
                        </div>
                    </section>
                    {otherBooks.length === 0 ? null : (
                        <section className="min-w-0">
                            <SectionHead title={flows.otherBooks} />
                            {otherBooks.map((book) => (
                                <DetailRow key={book.code}>
                                    <span className="text-app-ink min-w-0 wrap-anywhere">{book.name}</span>
                                    <span className="shrink-0 font-mono font-medium whitespace-nowrap tabular-nums">
                                        <AccountMoney align="end" amount={book.total} currency={book.code} />
                                    </span>
                                </DetailRow>
                            ))}
                        </section>
                    )}
                </div>
            </div>
        </main>
    );
}
