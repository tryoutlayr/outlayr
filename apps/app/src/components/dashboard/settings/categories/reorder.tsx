import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons/core-free-icons/ArrowUp01Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Fragment, useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { flowMotion, restingUnder } from "@/components/ui/flow-motion";
import { toast } from "@/components/ui/toast";
import { cn } from "@/lib/utils";

import type { Category, CategoryNode } from "./model";
import { useCategoryWrites } from "./write";

export const moved = <Item,>(items: readonly Item[], from: number, to: number) => {
    const next = [...items];
    const [item] = next.splice(from, 1);
    if (item !== undefined) {
        next.splice(to, 0, item);
    }
    return next;
};

const SLOT = "size-8 max-sm:size-11 shrink-0";

function ReorderRow({
    canDown,
    canUp,
    depth,
    dragging,
    onDragStart,
    onMove,
    row,
    scope,
}: {
    canDown: boolean;
    canUp: boolean;
    depth: 0 | 1;
    dragging: boolean;
    onDragStart: (event: PointerEvent<HTMLButtonElement>) => void;
    onMove: (delta: number) => void;
    row: Category;
    scope: string;
}) {
    const copy = useIntlayer("dashboard-categories");
    const name = row.name ?? "";
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            event.preventDefault();
            onMove(event.key === "ArrowUp" ? -1 : 1);
        }
    };
    return (
        <div
            className={cn(
                "app-reorder-row group border-app-rule flex min-h-11 items-center gap-2.5 border-t py-2 first:border-t-0 max-sm:min-h-12",
                depth ? "pl-7" : "",
                dragging &&
                    "rounded-app-md z-10 [transform:translateY(-6px)] bg-[color-mix(in_oklab,var(--color-app-ink)_11%,var(--color-app-float))] shadow-(--shadow-app-segment) motion-reduce:transform-none"
            )}
            data-dragging={dragging || undefined}
            data-reorder-id={row.localId}
            data-reorder-scope={scope}
        >
            <Button
                aria-label={copy.move({ name }).value}
                className="text-app-muted cursor-grab touch-none active:cursor-grabbing max-sm:size-11"
                onKeyDown={onKeyDown}
                onPointerDown={onDragStart}
                size="icon-sm"
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon icon={DragDropVerticalIcon} size={16} />
            </Button>
            <span
                aria-hidden
                className="size-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: row.color ?? "var(--color-app-muted)" }}
            />
            <span className="text-app-body min-w-0 flex-1 font-medium wrap-anywhere">{row.name}</span>
            <div className="flex shrink-0 items-center gap-1">
                {canUp ? (
                    <Button
                        aria-label={copy.moveUp({ name }).value}
                        className="text-app-muted size-8 max-sm:size-11"
                        onClick={() => onMove(-1)}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowUp01Icon} size={16} />
                    </Button>
                ) : (
                    <span aria-hidden className={SLOT} />
                )}
                {canDown ? (
                    <Button
                        aria-label={copy.moveDown({ name }).value}
                        className="text-app-muted size-8 max-sm:size-11"
                        onClick={() => onMove(1)}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={ArrowDown01Icon} size={16} />
                    </Button>
                ) : (
                    <span aria-hidden className={SLOT} />
                )}
            </div>
        </div>
    );
}

export function ReorderList({ tree }: { tree: readonly CategoryNode[] }) {
    const copy = useIntlayer("dashboard-categories");
    const settings = useIntlayer("dashboard-settings").frame;
    const writes = useCategoryWrites();
    const [drag, setDrag] = useState<{ id: string; order: readonly string[]; scope: string } | null>(null);
    const [announcement, setAnnouncement] = useState<ReactNode>(null);
    const seq = useRef(0);
    const status = useRef<string | null>(null);

    const orderFor = (scope: string) =>
        scope === "top"
            ? tree.map((node) => node.localId)
            : (tree.find((node) => node.localId === scope)?.children.map((child) => child.localId) ?? []);
    const shown = (scope: string, ids: readonly string[]) => (drag?.scope === scope ? drag.order : ids);

    const commitOrder = (order: readonly string[], movedName?: string, position?: number) => {
        const done = writes.reorder(order);
        if (!done) {
            return;
        }
        const current = seq.current + 1;
        seq.current = current;
        if (movedName !== undefined && position !== undefined) {
            setAnnouncement(copy.movedTo({ name: movedName, position: String(position), total: String(order.length) }));
        }
        if (status.current !== null) {
            toast.dismiss(status.current);
            status.current = null;
        }
        const id = toast(settings.saving.value, { duration: Infinity });
        status.current = id;
        void done.then((ok) => {
            if (seq.current !== current) {
                return;
            }
            if (ok) {
                toast.success(settings.saved.value, { duration: 1800, id });
                return;
            }
            toast.dismiss(id);
            const retry = toast.error(settings.saveFailedRestored.value, {
                action: {
                    label: settings.retry.value,
                    onAction: () => {
                        if (seq.current === current) {
                            commitOrder(order);
                        }
                    },
                },
                duration: 10_000,
            });
            status.current = retry;
        });
    };

    const start = (event: PointerEvent<HTMLButtonElement>, id: string, scope: string, name: string) => {
        const { pointerId } = event;
        event.currentTarget.setPointerCapture(pointerId);
        const rowsIn = event.currentTarget.closest("[data-reorder-list]");
        let order = orderFor(scope);
        setDrag({ id, order, scope });
        const onMove = (move: globalThis.PointerEvent) => {
            if (move.pointerId !== pointerId) {
                return;
            }
            const rows = rowsIn?.querySelectorAll<HTMLElement>(`[data-reorder-scope="${scope}"]`) ?? [];
            const target = restingUnder(rows, move.clientY)?.row.dataset.reorderId;
            if (!target || target === id) {
                return;
            }
            order = moved(order, order.indexOf(id), order.indexOf(target));
            setDrag({ id, order, scope });
        };
        const stop = () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            window.removeEventListener("pointercancel", onCancel);
            setDrag(null);
        };
        function onUp(up: globalThis.PointerEvent) {
            if (up.pointerId === pointerId) {
                stop();
                commitOrder(order, name, order.indexOf(id) + 1);
            }
        }
        function onCancel(cancel: globalThis.PointerEvent) {
            if (cancel.pointerId === pointerId) {
                stop();
            }
        }
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        window.addEventListener("pointercancel", onCancel);
    };

    const keyMove = (id: string, scope: string, delta: number, name: string) => {
        const order = orderFor(scope);
        const from = order.indexOf(id);
        const to = from + delta;
        if (from === -1 || to < 0 || to >= order.length) {
            return;
        }
        commitOrder(moved(order, from, to), name, to + 1);
    };

    const byId = new Map(tree.flatMap((node) => [node, ...node.children]).map((row) => [row.localId, row]));
    const rowsOf = (scope: string, ids: readonly string[]) =>
        shown(scope, ids).flatMap((id) => {
            const row = byId.get(id);
            return row ? [row] : [];
        });
    const top = rowsOf(
        "top",
        tree.map((node) => node.localId)
    );
    return (
        <>
            <output aria-live="polite" className="sr-only">
                {announcement}
            </output>
            <div data-reorder-list ref={flowMotion}>
                {top.map((row, index) => {
                    const children = rowsOf(row.localId, orderFor(row.localId));
                    return (
                        <Fragment key={row.localId}>
                            <ReorderRow
                                canDown={index < top.length - 1}
                                canUp={index > 0}
                                depth={0}
                                dragging={drag?.id === row.localId}
                                onDragStart={(event) => start(event, row.localId, "top", row.name ?? "")}
                                onMove={(delta) => keyMove(row.localId, "top", delta, row.name ?? "")}
                                row={row}
                                scope="top"
                            />
                            {children.map((child, childIndex) => (
                                <ReorderRow
                                    canDown={childIndex < children.length - 1}
                                    canUp={childIndex > 0}
                                    depth={1}
                                    dragging={drag?.id === child.localId}
                                    key={child.localId}
                                    onDragStart={(event) => start(event, child.localId, row.localId, child.name ?? "")}
                                    onMove={(delta) => keyMove(child.localId, row.localId, delta, child.name ?? "")}
                                    row={child}
                                    scope={row.localId}
                                />
                            ))}
                        </Fragment>
                    );
                })}
            </div>
        </>
    );
}
