import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowLeft02Icon from "@hugeicons/core-free-icons/ArrowLeft02Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import { useTimers } from "@outlayr/shared/lifecycle";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { reorderedAccounts } from "@/lib/account-writes";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";

import { Card, Section } from "./accounts-ui";
import { useAccountFlows } from "./flows";
import { Glyph } from "./glyph";
import { accountRows, groupRows, sortRows, storedSort } from "./model";
import type { AccountRow, AccountSort } from "./model";
import { Segments } from "./parts";

const PREVIEW_COUNT = 3;

const moved = (ids: readonly string[], id: string, to: number) => {
    const rest = ids.filter((each) => each !== id);
    return [...rest.slice(0, to), id, ...rest.slice(to)];
};

function Rows({ onMove, rows }: { onMove: (id: string, to: number) => void; rows: readonly AccountRow[] }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const { money } = useDisplayFormat();
    const timers = useTimers();
    const list = useRef<HTMLDivElement>(null);
    const [dragging, setDragging] = useState<string | null>(null);

    const onDrag = (event: PointerEvent, id: string) => {
        if (dragging !== id) {
            return;
        }
        const slots = [...(list.current?.children ?? [])];
        const to = slots.filter((slot) => {
            const { bottom, top } = slot.getBoundingClientRect();
            return (top + bottom) / 2 < event.clientY;
        }).length;
        const from = rows.findIndex((row) => row.id === id);
        // The dragged row counts as a slot above the pointer once it has moved past its own middle.
        const next = to > from ? to - 1 : to;
        if (next !== from) {
            onMove(id, next);
        }
    };
    const onKey = (event: KeyboardEvent, id: string, index: number) => {
        const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
        if (step === undefined) {
            return;
        }
        event.preventDefault();
        const to = index + step;
        if (to >= 0 && to < rows.length) {
            const handle = event.currentTarget;
            onMove(id, to);
            // React moves the row's node to reorder it, and the browser drops focus from a moved node.
            timers.frame(() => handle instanceof HTMLElement && handle.focus());
        }
    };

    return (
        <div ref={list}>
            {rows.map((row, index) => {
                const lifted = dragging === row.id;
                return (
                    <div
                        className={`flex min-h-14 items-center gap-2 px-2 py-2 last:border-b-0 sm:gap-3 sm:px-4 ${lifted ? "bg-card border-app-ghost shadow-app-popover rounded-app-lg relative z-10 -mx-1.5 border" : "border-b"}`}
                        key={row.id}
                    >
                        <Button
                            aria-label={flows.reorderMove({ name: row.name }).value}
                            className={`-mx-0.75 size-6 cursor-grab touch-none ${lifted ? "text-app-tint hover:not-disabled:text-app-tint hover:not-disabled:bg-transparent" : "text-muted-foreground"}`}
                            onKeyDown={(event) => onKey(event, row.id, index)}
                            onPointerCancel={() => setDragging(null)}
                            onPointerDown={(event) => {
                                event.currentTarget.setPointerCapture(event.pointerId);
                                setDragging(row.id);
                            }}
                            onPointerMove={(event) => onDrag(event, row.id)}
                            onPointerUp={() => setDragging(null)}
                            size="icon-sm"
                            variant="ghost"
                        >
                            <Glyph icon={DragDropVerticalIcon} size={18} strokeWidth={2.5} />
                        </Button>
                        <span className="text-muted-foreground text-app-caption w-4.5 shrink-0 text-end font-mono tabular-nums max-sm:hidden">
                            {index + 1}
                        </span>
                        <AccountTile account={row.look} size="logo" />
                        <div className="min-w-0 flex-1">
                            <b className="text-app-body block font-medium wrap-anywhere">{row.name}</b>
                            <small className="text-muted-foreground text-app-body block truncate">{row.currency}</small>
                        </div>
                        <span className="text-app-label font-mono font-medium whitespace-nowrap tabular-nums">
                            {money(row.balance, row.currency)}
                        </span>
                    </div>
                );
            })}
        </div>
    );
}

function Group({
    aside,
    empty,
    onMove,
    rows,
    title,
}: {
    aside?: ReactNode;
    empty?: ReactNode;
    onMove: (id: string, to: number) => void;
    rows: readonly AccountRow[];
    title: ReactNode;
}) {
    if (rows.length === 0) {
        return empty ?? null;
    }
    return (
        <Card
            aside={aside}
            className="overflow-visible"
            count={rows.length}
            panelClassName="overflow-visible rounded-b-3xl"
            title={title}
        >
            <Rows onMove={onMove} rows={rows} />
        </Card>
    );
}

/** Drafts the order here and writes only on Save order; Cancel leaves the ledger untouched. */
export function ReorderAccounts() {
    const { ledger, overview } = useDashboard();
    const { actions, detail, flows, kpi, list, table } = useIntlayer("dashboard-accounts");
    const { open, sort: saveSort } = useAccountFlows();
    const { money } = useDisplayFormat();
    const committer = useLedgerCommitter();
    const navigate = useNavigate();
    // Both stay unset until the first change: a reload paints the local copy, and sync may still move rows under it.
    const [pickedSort, setSort] = useState<AccountSort | null>(null);
    const [movedIds, setDraft] = useState<readonly string[] | null>(null);
    const all = accountRows(ledger, overview);
    const sort = pickedSort ?? storedSort(ledger);
    const draft = movedIds ?? all.map((row) => row.id);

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
            // oxlint-disable-next-line react/purity -- runs on a click, not during render.
            void committer.commit(reorderedAccounts(order, Date.now()), { failed: flows.reorderFailed.value });
        }
        saveSort(sort);
        void navigate({ to: "/accounts", viewTransition: viewTransition("push-left", { back: true }) });
    };

    const hint = <span className="font-sans tracking-normal">{flows.reorderHint}</span>;
    const netWorth = kpi.netWorth.value;
    const preview = (
        <div className="flex flex-col">
            {[...assets, ...cards].slice(0, PREVIEW_COUNT).map((row) => (
                <div className="flex h-9 min-w-0 items-center gap-2" key={row.id}>
                    <AccountTile account={row.look} size="logo" />
                    <span className="text-app-label min-w-0 truncate">{row.name}</span>
                    <span className="text-app-label ms-auto font-mono tabular-nums">
                        {money(row.balance, row.currency)}
                    </span>
                </div>
            ))}
            <div className="mt-2 flex h-9 items-center gap-3 border-t pt-2">
                <span className="text-app-label text-muted-foreground">{netWorth}</span>
                <span className="text-app-label ms-auto font-mono font-medium tabular-nums">
                    {money(overview.balances.net, ledger.currency)}
                </span>
            </div>
        </div>
    );
    return (
        <main className="@container min-w-0 px-4 pb-5 sm:px-6">
            <PageBar
                leading={
                    <Button
                        aria-label={detail.back.value}
                        className="rounded-app-md shrink-0"
                        nativeButton={false}
                        render={<Link to="/accounts" viewTransition={viewTransition("push-left", { back: true })} />}
                        size="icon"
                        variant="outline"
                    >
                        <Glyph icon={ArrowLeft02Icon} className="text-muted-foreground" size={17} />
                    </Button>
                }
                title={actions.reorder}
            >
                <Button
                    nativeButton={false}
                    render={<Link to="/accounts" viewTransition={viewTransition("push-left", { back: true })} />}
                    variant="outline"
                >
                    {flows.cancel}
                </Button>
                <Button onClick={done}>{flows.reorderDone}</Button>
            </PageBar>
            <Segments
                onPick={setSort}
                options={[
                    { label: actions.yourOrder, value: "order" },
                    { label: actions.byBalance, value: "balance" },
                ]}
                value={sort}
            />
            <div className="mt-3.5 grid min-w-0 grid-cols-1 gap-3.5 @4xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                <div className="flex min-w-0 flex-col gap-3.5">
                    <Group aside={hint} onMove={moveIn(assets)} rows={assets} title={list.accounts} />
                    <Group
                        aside={assets.length === 0 ? hint : undefined}
                        empty={
                            <Section title={list.cards}>
                                <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2">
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
                            </Section>
                        }
                        onMove={moveIn(cards)}
                        rows={cards}
                        title={list.cards}
                    />
                </div>
                <Section title={flows.orderPreview}>
                    <div data-motion="dissolve" key={sort}>
                        {preview}
                    </div>
                </Section>
            </div>
        </main>
    );
}
