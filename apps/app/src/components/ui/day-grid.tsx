import { createRovingFocus, definePrimitive } from "@ui-sdk/core";
import { createParts } from "@ui-sdk/react/primitive";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/lib/utils";

const WEEK = 7;
/** Milliseconds between one diagonal of dots arriving and the next. */
const STAGGER = 22;

interface DayGridOptions {
    flow?: "column" | "row";
    onPick?: (index: number) => void;
    picked?: number | null;
}

interface DayGridState {
    focused: string | null;
    picked: number | null;
}

// A cell's key is its place in the run of days.
const dayGrid = definePrimitive({
    name: "day-grid",
    options: { flow: "string", onPick: "callback", picked: "number" },
    state: (options: DayGridOptions): DayGridState => ({ focused: null, picked: options.picked ?? null }),
    sync: (options) => ({ picked: options.picked ?? null }),
    api: (context) => {
        const roving = createRovingFocus<DayGridState, { value: string }>(context, {
            slot: "cell",
            key: "focused",
            remember: false,
            preferred: (cell) => Number(cell.key) === context.store.get().picked,
            claims: (state, cell) => state.picked === null || Number(cell.key) === state.picked,
            move: (event, { from, items, rtl }) => {
                const column = context.options().flow === "column";
                const along = (rtl ? -1 : 1) * (column ? WEEK : 1);
                const across = column ? 1 : WEEK;
                const at = items.indexOf(from);
                // Past an edge the press stays the page's, as it was: an arrow there scrolls.
                switch (event.key) {
                    case "ArrowDown": {
                        return items[at + across]?.key;
                    }
                    case "ArrowLeft": {
                        return items[at - along]?.key;
                    }
                    case "ArrowRight": {
                        return items[at + along]?.key;
                    }
                    case "ArrowUp": {
                        return items[at - across]?.key;
                    }
                    case "End": {
                        return items.at(-1)?.key;
                    }
                    case "Home": {
                        return items[0]?.key;
                    }
                    default: {
                        return undefined;
                    }
                }
            },
        });
        const pick = (key: string) => context.options().onPick?.(Number(key));
        return {
            keydown(event: KeyboardEvent, el: HTMLElement) {
                const moved = roving.keydown(event, el);
                // Home or End on the day that has focus is handled, and picks nothing.
                if (moved && moved.key !== moved.from) {
                    pick(moved.key);
                }
            },
            pick,
            roving,
        };
    },
    slots: (slot) => ({
        root: slot({ role: "group" }),
        cell: slot<{ value: string }>({
            focus: "roving",
            props: { value: "string" },
            attrs: (state, part) => ({
                type: "button",
                "aria-pressed": String(Number(part.key) === state.picked),
                tabindex: part.api.roving.tabIndex(state, part),
            }),
            press: ({ api, key }) => api.pick(key),
            on: {
                keydown: (event, { api, el }) => {
                    if (el) {
                        api.keydown(event, el);
                    }
                },
            },
            bind: (el, part) => part.api.roving.bind(el, part),
        }),
    }),
});

const parts = createParts(dayGrid, { root: "div", cell: "button" });

// Quietest to busiest. A dot keeps its cell's box and scales inside it, so the levels share one center.
const LEVELS = [
    { dot: "bg-app-strong [scale:0.16]", swatch: "w-[calc(14px*0.16)]" },
    {
        dot: "bg-[color-mix(in_oklab,var(--pu-color)_45%,var(--color-app-fill))] [scale:0.36]",
        swatch: "w-[calc(14px*0.36)]",
    },
    {
        dot: "bg-[color-mix(in_oklab,var(--pu-color)_62%,var(--color-app-fill))] [scale:0.56]",
        swatch: "w-[calc(14px*0.56)]",
    },
    {
        dot: "bg-[color-mix(in_oklab,var(--pu-color)_80%,var(--color-app-fill))] [scale:0.78]",
        swatch: "w-[calc(14px*0.78)]",
    },
    { dot: "bg-(--pu-color) [scale:1]", swatch: "w-3.5" },
] as const;

type DayLevel = 0 | 1 | 2 | 3 | 4;

// `--pu-color` is the tone `categoryTone` writes; without one the dots take the app's tint.
const TONE = "[--pu-color:var(--primary)]";

const FLOW = {
    column: "auto-cols-fr grid-flow-col grid-rows-[repeat(7,auto)]",
    row: "grid-cols-7",
} as const;

interface DayGridProps extends Omit<ComponentProps<"div">, "children"> {
    cells: readonly { label: string; level: DayLevel }[];
    /** Whether a week fills a row, or a column. */
    flow?: keyof typeof FLOW;
    /** Empty places before the first day, which put it under its weekday. */
    offset?: number;
    /** Called with a day's place in `cells` when it is pressed, or reached with the arrow keys. */
    onPick?: (index: number) => void;
    /** The day that reads as pressed. With focus elsewhere, Tab lands on it. */
    picked?: number | null;
}

/** A run of days as dots, each sized by its level. One Tab stop: the arrow keys, Home and End move between days. */
function DayGrid({ cells, className, flow = "row", offset = 0, ...props }: DayGridProps) {
    return (
        <parts.Root className={cn("relative grid w-full gap-1", TONE, FLOW[flow], className)} flow={flow} {...props}>
            {Array.from({ length: offset }, (_, index) => (
                <span aria-hidden key={`lead-${index}`} />
            ))}
            {cells.map((cell, index) => {
                const place = offset + index;
                return (
                    <parts.Cell
                        aria-label={cell.label}
                        className="focus-visible:ring-ring focus-visible:ring-offset-background relative flex aspect-square w-full cursor-pointer items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-offset-2"
                        key={index}
                        value={String(index)}
                    >
                        <span
                            className={cn(
                                "block size-full animate-[day-grid-in_420ms_cubic-bezier(0.34,1.56,0.64,1)_backwards] rounded-full transition-[scale,box-shadow] duration-200 ease-[cubic-bezier(0.34,1.56,0.64,1)] motion-reduce:animate-none motion-reduce:transition-none",
                                LEVELS[cell.level].dot,
                                cell.level === 4 &&
                                    "shadow-[0_0_14px_color-mix(in_oklab,var(--pu-color)_45%,transparent)]"
                            )}
                            style={{ animationDelay: `${(Math.floor(place / WEEK) + (place % WEEK)) * STAGGER}ms` }}
                        />
                    </parts.Cell>
                );
            })}
        </parts.Root>
    );
}

/** The five sizes, quietest to busiest, with a word at each end. */
function DayGridLegend({
    className,
    less,
    more,
    ...props
}: Omit<ComponentProps<"div">, "children"> & { less: ReactNode; more: ReactNode }) {
    return (
        <div
            className={cn("text-muted-foreground text-app-label flex items-center gap-1.5", TONE, className)}
            data-slot="day-grid-legend"
            {...props}
        >
            <span className="mr-0.5">{less}</span>
            {LEVELS.map((level) => (
                <span
                    aria-hidden
                    className={cn("flex h-4 items-center justify-center", level.swatch)}
                    key={level.swatch}
                >
                    <span className={cn("block size-3.5 shrink-0 rounded-full", level.dot)} />
                </span>
            ))}
            <span className="ml-0.5">{more}</span>
        </div>
    );
}

/** A letter over each column of a grid whose weeks fill rows. Each day's own label has its date. */
function DayGridWeekdays({
    className,
    labels,
    ...props
}: Omit<ComponentProps<"div">, "children"> & { labels: readonly string[] }) {
    return (
        <div
            aria-hidden
            className={cn("dash-figure text-muted-foreground text-app-micro grid grid-cols-7 gap-1", className)}
            data-slot="day-grid-weekdays"
            {...props}
        >
            {labels.map((label, index) => (
                <span className="flex items-center justify-center" key={index}>
                    {label}
                </span>
            ))}
        </div>
    );
}

export { DayGrid, DayGridLegend, DayGridWeekdays };
export type { DayLevel };
