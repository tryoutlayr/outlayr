import AlertCircleIcon from "@hugeicons/core-free-icons/AlertCircleIcon";
import ArrowUp02Icon from "@hugeicons/core-free-icons/ArrowUp02Icon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import DragDropVerticalIcon from "@hugeicons/core-free-icons/DragDropVerticalIcon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PauseIcon from "@hugeicons/core-free-icons/PauseIcon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import PlayIcon from "@hugeicons/core-free-icons/PlayIcon";
import TestTubeIcon from "@hugeicons/core-free-icons/TestTubeIcon";
import { useOnUnmount, useWhen } from "@outlayr/shared/lifecycle";
import { useRef, useState } from "react";
import type { KeyboardEvent, PointerEvent } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { restingUnder } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@/components/ui/menu-content";
import { Switch } from "@/components/ui/switch";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { categoryOf, tagsOf } from "@/lib/rules";
import type { Rule } from "@/lib/rules";

import { Glyph } from "../accounts/glyph";
import type { RulesData } from "./data";
import { CELL, CategoryBadge, ConditionList, FIGURE, HEAD, LIT, NAME, TagMarks } from "./parts";

export interface RuleActions {
    onDelete: (rule: Rule) => void;
    onDuplicate: (rule: Rule) => void;
    onEdit: (rule: Rule) => void;
    onMove: (rule: Rule, position: number) => void;
    onRun: (rule: Rule) => void;
    onTest: (rule: Rule) => void;
    onToggle: (rule: Rule, on: boolean) => void;
}

export interface Moving {
    name: string;
    position: number;
}

const OVER = "relative z-1";
const DIMMED = "opacity-45";

function RowMenu({
    actions,
    onOpenChange,
    rule,
}: {
    actions: RuleActions;
    onOpenChange: (open: boolean) => void;
    rule: Rule;
}) {
    const { menu, runPast } = useIntlayer("dashboard-rules");
    return (
        <Menu onOpenChange={onOpenChange}>
            <MenuTrigger
                aria-label={menu.more({ name: rule.name }).value}
                render={
                    <Button className={`text-muted-foreground ${OVER}`} look="panel" size="icon-sm" variant="ghost" />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={17} />
            </MenuTrigger>
            <MenuContent align="end" className="w-60" sideOffset={6}>
                <MenuItem onClick={() => actions.onEdit(rule)}>
                    <Glyph icon={PencilEdit01Icon} size={16} />
                    {menu.edit}
                </MenuItem>
                <MenuItem onClick={() => actions.onTest(rule)}>
                    <Glyph icon={TestTubeIcon} size={16} />
                    {menu.test}
                </MenuItem>
                <MenuItem onClick={() => actions.onRun(rule)}>
                    <Glyph icon={PlayIcon} size={16} />
                    {runPast}
                </MenuItem>
                <MenuItem onClick={() => actions.onDuplicate(rule)}>
                    <Glyph icon={Copy01Icon} size={16} />
                    {menu.duplicate}
                </MenuItem>
                <MenuSeparator />
                <MenuItem onClick={() => actions.onMove(rule, 0)}>
                    <Glyph icon={ArrowUp02Icon} size={16} />
                    {menu.top}
                </MenuItem>
                <MenuItem onClick={() => actions.onToggle(rule, !rule.on)}>
                    <Glyph icon={rule.on ? PauseIcon : PlayIcon} size={16} />
                    {rule.on ? menu.disable : menu.enable}
                </MenuItem>
                <MenuSeparator />
                <MenuItem onClick={() => actions.onDelete(rule)} variant="destructive">
                    <Glyph icon={Delete02Icon} size={16} />
                    {menu.delete}
                </MenuItem>
            </MenuContent>
        </Menu>
    );
}

interface Drag {
    gap: number;
    id: string;
}

const slotOf = (from: number, gap: number) => (gap > from ? gap - 1 : gap);

export function RuleList({
    actions,
    data,
    editing,
    filtered,
    onMoving,
    rules,
}: {
    actions: RuleActions;
    data: RulesData;
    editing: string | null;
    filtered: boolean;
    onMoving: (moving: Moving | null) => void;
    rules: readonly Rule[];
}) {
    const { columns, menu, tabs } = useIntlayer("dashboard-rules");
    const [drag, setDrag] = useState<Drag | null>(null);
    const stopDrag = useRef<(() => void) | null>(null);
    const [menuFor, setMenuFor] = useState<string | null>(null);
    const conflicted = new Set(data.conflicts.map((conflict) => conflict.first.id));
    const positions = new Map(data.book.rules.map((rule, index) => [rule.id, index + 1]));

    const start = (event: PointerEvent<HTMLButtonElement>, rule: Rule) => {
        // One drag at a time: a second finger would take over what ends the first.
        if (event.button !== 0 || stopDrag.current) {
            return;
        }
        const handle = event.currentTarget;
        const from = rules.findIndex((row) => row.id === rule.id);
        let gap = from;
        handle.setPointerCapture(event.pointerId);
        setDrag({ gap, id: rule.id });
        onMoving({ name: rule.name, position: from + 1 });
        const { pointerId } = event;
        const onMove = (move: globalThis.PointerEvent) => {
            if (move.pointerId !== pointerId) {
                return;
            }
            if (!handle.isConnected) {
                stop();
                return;
            }
            const rows = handle.closest("tbody")?.querySelectorAll<HTMLElement>("[data-rule-id]") ?? [];
            const under = restingUnder(rows, move.clientY);
            const over = rules.findIndex((each) => each.id === under?.row.dataset.ruleId);
            // Over the held rule itself, which already sits in its new slot.
            if (!under || over === -1 || over === from) {
                return;
            }
            const next = under.half === "top" ? over : over + 1;
            if (next !== gap) {
                gap = next;
                setDrag({ gap, id: rule.id });
                onMoving({ name: rule.name, position: slotOf(from, gap) + 1 });
            }
        };
        const stop = () => {
            globalThis.removeEventListener("pointermove", onMove);
            globalThis.removeEventListener("pointerup", onUp);
            globalThis.removeEventListener("pointercancel", onCancel);
            globalThis.removeEventListener("blur", stop);
            globalThis.removeEventListener("keydown", onKey, true);
            stopDrag.current = null;
            setDrag(null);
            onMoving(null);
        };
        function onCancel(cancel: globalThis.PointerEvent) {
            if (cancel.pointerId === pointerId) {
                stop();
            }
        }
        function onUp(up: globalThis.PointerEvent) {
            if (up.pointerId !== pointerId) {
                return;
            }
            stop();
            const to = slotOf(from, gap);
            if (to !== from && handle.isConnected) {
                actions.onMove(rule, to);
            }
        }
        function onKey(key: globalThis.KeyboardEvent) {
            if (!handle.isConnected) {
                stop();
            } else if (key.key === "Escape") {
                key.preventDefault();
                key.stopPropagation();
                stop();
            }
        }
        stopDrag.current = stop;
        // On the window: the row moves in the page while it is held, and the browser drops the capture then.
        globalThis.addEventListener("pointermove", onMove);
        globalThis.addEventListener("pointerup", onUp);
        globalThis.addEventListener("pointercancel", onCancel);
        // Without the capture, a release in another window never gets here.
        globalThis.addEventListener("blur", stop);
        globalThis.addEventListener("keydown", onKey, true);
    };

    const keyMove = (event: KeyboardEvent, rule: Rule, index: number) => {
        if (event.key !== "ArrowUp" && event.key !== "ArrowDown") {
            return;
        }
        event.preventDefault();
        const to = index + (event.key === "ArrowUp" ? -1 : 1);
        if (to >= 0 && to < rules.length) {
            actions.onMove(rule, to);
        }
    };

    const from = drag ? rules.findIndex((rule) => rule.id === drag.id) : -1;
    const [held] = rules.slice(from, from + 1);
    // Another device can delete the held rule, and then no event of the pointer has to follow.
    useWhen(drag !== null && !held, () => {
        stopDrag.current?.();
        return undefined;
    });
    // Deleting the last rule takes this list with it.
    useOnUnmount(() => stopDrag.current?.());
    // The rows make room while the rule is held, and dropping it only saves what is already on screen.
    const order = drag && held ? rules.toSpliced(from, 1).toSpliced(slotOf(from, drag.gap), 0, held) : rules;
    return (
        <Table className="w-full table-fixed" containerClassName="overflow-hidden" variant="flush">
            <TableHeader className="max-sm:hidden">
                <TableRow className="border-0 hover:bg-transparent">
                    <TableHead className={`${HEAD} w-14 sm:w-28`} scope="col">
                        {columns.order}
                    </TableHead>
                    <TableHead className={HEAD} scope="col">
                        {columns.rule}
                    </TableHead>
                    <TableHead className={`${HEAD} max-md:hidden md:w-[24%]`} scope="col">
                        {columns.when}
                    </TableHead>
                    <TableHead className={`${HEAD} max-md:hidden md:w-[20%]`} scope="col">
                        {columns.outcome}
                    </TableHead>
                    <TableHead align="end" className={`${HEAD} max-md:hidden md:w-[7%]`} scope="col">
                        {columns.matches}
                    </TableHead>
                    <TableHead className={`${HEAD} w-12 px-1!`} scope="col">
                        {columns.on}
                    </TableHead>
                    <TableHead className={`${HEAD} w-9 pe-2!`} scope="col" />
                </TableRow>
            </TableHeader>
            <TableBody data-flow-group>
                {order.map((rule, index) => {
                    const stat = data.stats.byRule.get(rule.id);
                    const categoryId = categoryOf(rule);
                    const lifted = drag?.id === rule.id;
                    const lit = editing === rule.id || menuFor === rule.id;
                    const dim = rule.on ? "" : DIMMED;
                    return (
                        <TableRow
                            className={`relative ${lit ? LIT : "hover:bg-app-hover"} ${lifted ? "bg-app-fill hover:bg-app-fill z-1" : ""}`}
                            data-rule-id={rule.id}
                            key={rule.id}
                        >
                            <TableCell
                                className={`${CELL} max-sm:w-10 max-sm:px-2! ${filtered ? "max-sm:hidden" : ""}`}
                            >
                                <div className="flex items-center gap-1.5">
                                    {filtered ? null : (
                                        <IconButton
                                            className={`-mx-1.5 cursor-grab touch-none active:cursor-grabbing ${OVER} ${lifted ? "text-app-tint" : "text-muted-foreground"} ${dim}`}
                                            icon={DragDropVerticalIcon}
                                            label={menu.move({ name: rule.name }).value}
                                            onKeyDown={(event) => keyMove(event, rule, index)}
                                            onPointerDown={(event) => start(event, rule)}
                                            size="sm"
                                        />
                                    )}
                                    <span
                                        className={`${FIGURE} text-muted-foreground text-app-label max-sm:hidden ${dim}`}
                                    >
                                        {drag ? index + 1 : (positions.get(rule.id) ?? index + 1)}
                                    </span>
                                </div>
                            </TableCell>
                            <TableCell className={`${CELL} min-w-0 max-sm:px-1`}>
                                <span className="flex min-w-0 flex-col gap-0.5">
                                    <span className="flex min-w-0 items-start gap-1.5">
                                        <button
                                            className={`${NAME} ${dim} after:rounded-app-sm focus-visible:after:outline-app-focus min-w-0 cursor-pointer text-start wrap-anywhere outline-none after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2`}
                                            onClick={() => actions.onEdit(rule)}
                                            type="button"
                                        >
                                            {rule.name}
                                        </button>
                                        {conflicted.has(rule.id) ? (
                                            <span className="text-app-warn mt-0.5 flex flex-none items-center">
                                                <span className="sr-only">{tabs.conflicts}</span>
                                                <Glyph aria-hidden icon={AlertCircleIcon} size={14} />
                                            </span>
                                        ) : null}
                                    </span>
                                    <span className={`${dim} md:hidden`}>
                                        <ConditionList conditions={rule.conditions} />
                                    </span>
                                </span>
                            </TableCell>
                            <TableCell className={`${CELL} max-md:hidden ${dim}`}>
                                <ConditionList conditions={rule.conditions} />
                            </TableCell>
                            <TableCell className={`${CELL} max-md:hidden ${dim}`}>
                                <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
                                    {categoryId === null ? null : <CategoryBadge id={categoryId} />}
                                    <TagMarks ids={tagsOf(rule)} names={data.tagNames} />
                                </span>
                            </TableCell>
                            <TableCell align="end" className={`${CELL} ${FIGURE} max-md:hidden`}>
                                <span className={`text-app-body ${dim}`}>{stat?.count ?? 0}</span>
                            </TableCell>
                            <TableCell className={`${CELL} w-12 px-1!`}>
                                <Switch
                                    aria-label={menu.toggle({ name: rule.name }).value}
                                    checked={rule.on}
                                    className={OVER}
                                    onCheckedChange={(on) => actions.onToggle(rule, on)}
                                />
                            </TableCell>
                            <TableCell className={`${CELL} w-10 ps-0!`}>
                                <RowMenu
                                    actions={actions}
                                    onOpenChange={(open) =>
                                        setMenuFor((current) => {
                                            if (open) {
                                                return rule.id;
                                            }
                                            return current === rule.id ? null : current;
                                        })
                                    }
                                    rule={rule}
                                />
                            </TableCell>
                        </TableRow>
                    );
                })}
            </TableBody>
        </Table>
    );
}
