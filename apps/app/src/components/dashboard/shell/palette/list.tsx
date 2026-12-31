import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import {
    CommandEmpty,
    CommandGroup,
    CommandGroupLabel,
    CommandItem,
    CommandList,
    CommandMark,
    CommandStatus,
    matchesCommand,
} from "@/components/ui/command";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { cn } from "@/lib/utils";

import { isPaletteOpen } from "../palette-open";
import { slideOut } from "./page-motion";
import { usePalette } from "./pages";
import type { Page } from "./pages";

export interface PaletteRow {
    aside?: ReactNode;
    checked?: boolean;
    className?: string;
    destructive?: boolean;
    detail?: ReactNode;
    /** Drawn for the text before the last key, so Enter waits for the next rows. */
    held?: boolean;
    icon: ReactNode;
    label: string;
    page?: Page;
    /** Its work is running, maybe since before the palette was opened. */
    pending?: string;
    run?: () => Promise<void> | void;
    /** Where its work is, read out while the row is drawn. */
    said?: string;
    style?: CSSProperties;
    value: string;
    verb?: "choose" | "go" | "retry" | "run";
}

export interface PaletteGroup {
    aside?: ReactNode;
    columns?: boolean;
    heading: ReactNode;
    key: string;
    /** A line under the rows, like the one for entries still on their way. */
    note?: ReactNode;
    rows: readonly PaletteRow[];
}

let drawn: ReadonlySet<string> = new Set();

/** Whether the palette is showing a row, for work that has to say elsewhere how it went when it is not. */
export const isRowDrawn = (value: string) => isPaletteOpen() && drawn.has(value);

export const rowIcon = (icon: IconSvgElement) => (
    <HugeiconsIcon className="text-muted-foreground shrink-0" icon={icon} size={18} strokeWidth={1.6} />
);

/** The rows of a page whose text has what was typed, without the groups that leaves empty. */
export const matching = (groups: readonly PaletteGroup[], query: string) =>
    groups
        .map((group) => ({ ...group, rows: group.rows.filter((row) => matchesCommand(row.label, query)) }))
        .filter((group) => group.rows.length > 0);

function Row({ row }: { row: PaletteRow }) {
    const { mark, query } = usePalette();
    const { checked, className, destructive, page, pending, run, value } = row;
    return (
        <CommandItem
            aria-busy={pending ? true : undefined}
            aria-checked={checked}
            aria-disabled={pending ? true : undefined}
            className={cn(
                "py-1.5",
                row.detail ? "min-h-12.5" : "min-h-9.25 max-sm:min-h-11",
                destructive && "text-destructive data-highlighted:text-destructive",
                className
            )}
            onSelect={() => {
                if (page) {
                    // So Back returns to this row, however it was pressed.
                    mark(value);
                }
                return pending ? undefined : run?.();
            }}
            page={page}
            style={row.style}
            value={value}
        >
            {row.icon}
            <span className="flex min-w-0 flex-1 flex-col">
                <span className={row.detail ? "min-w-0 wrap-anywhere" : "truncate"}>
                    <CommandMark query={query.trim()} text={row.label} />
                </span>
                {row.detail ? (
                    <span className="text-muted-foreground text-app-caption block min-w-0 wrap-anywhere">
                        {row.detail}
                    </span>
                ) : null}
            </span>
            {row.aside}
            {checked ? <HugeiconsIcon className="shrink-0" icon={Tick02Icon} size={16} strokeWidth={1.8} /> : null}
            {page ? (
                <HugeiconsIcon
                    className="text-muted-foreground shrink-0 rtl:-scale-x-100"
                    icon={ArrowRight01Icon}
                    size={14}
                    strokeWidth={1.8}
                />
            ) : null}
        </CommandItem>
    );
}

function Hint({ keys, text }: { keys: ReactNode; text: ReactNode }) {
    return (
        <span className="flex items-center gap-1.5">
            {keys}
            {text}
        </span>
    );
}

/** What the keys do now: the verb is the active row's, and with no row to run it is Escape's. */
function Footer({ active, end }: { active: PaletteRow | undefined; end?: ReactNode }) {
    const { page, query } = usePalette();
    const { palette: shell } = useIntlayer("dashboard-shell");
    const copy = useIntlayer("dashboard-palette");
    const escape = query === "" ? copy.back : copy.clearSearch;
    const leaves = page !== null || query !== "";
    const verb = active?.page ? "page" : (active?.verb ?? "run");
    return (
        <div
            data-slot="palette-footer"
            className={cn(
                "border-app-rule text-muted-foreground text-app-caption flex h-11 shrink-0 items-center gap-3 border-t px-4",
                // Only keys are left in it then, and a finger has none.
                !end && "pointer-coarse:hidden"
            )}
        >
            <span className="flex min-w-0 items-center gap-3 pointer-coarse:hidden">
                {active && !active.pending ? (
                    <>
                        <Hint
                            keys={
                                <KbdGroup>
                                    <Kbd className="px-1">↑</Kbd>
                                    <Kbd className="px-1">↓</Kbd>
                                </KbdGroup>
                            }
                            text={shell.move}
                        />
                        {active.held ? null : <Hint keys={<Kbd className="px-1">↵</Kbd>} text={copy.verbs[verb]} />}
                    </>
                ) : null}
                {(!active || active.pending) && leaves ? <Hint keys={<Kbd>Esc</Kbd>} text={escape} /> : null}
                {active?.pending ? <span className="truncate">{active.pending}</span> : null}
            </span>
            {end}
        </div>
    );
}

/** One page of the palette: its rows, what it says when there are none, and the footer that follows the active row. */
export function PaletteList({
    below,
    empty,
    end,
    groups,
    status,
}: {
    /** Stays under the rows while they scroll. */
    below?: ReactNode;
    /** Null while the rows are still on their way. */
    empty?: ReactNode;
    end?: ReactNode;
    groups: readonly PaletteGroup[];
    /** Read out when it changes. */
    status?: string;
}) {
    const { active, page, show } = usePalette();
    const copy = useIntlayer("dashboard-shell");
    const rows = groups.flatMap((group) => group.rows);
    const signature = rows.map(({ held, value }) => `${held ? "-" : "+"}${value}`).join("\n");
    // Before the paint, so the first row is lit in the same frame it is drawn.
    useLayoutMirror([page, signature], () => {
        show(
            page,
            rows.map(({ held = false, value }) => ({ held, value }))
        );
        drawn = new Set(rows.map((row) => row.value));
        return () => {
            drawn = new Set();
        };
    });
    const said = [status, ...rows.map((row) => row.said)].filter(Boolean).join(". ");
    return (
        <>
            <div
                className="flex min-h-0 flex-auto flex-col"
                data-page={page ?? ""}
                data-slot="palette-page"
                key={page}
                ref={slideOut}
            >
                <CommandList className="max-h-[min(31rem,62dvh)] empty:hidden max-sm:max-h-none">
                    {groups.map((group) => {
                        const items = group.rows.map((row) => <Row key={row.value} row={row} />);
                        return (
                            <CommandGroup
                                className="[&+&]:border-app-rule [&+&]:-mx-2 [&+&]:border-t [&+&]:px-2 [&+&]:pt-1"
                                key={group.key}
                            >
                                <CommandGroupLabel className="flex items-baseline justify-between gap-3">
                                    <span className="min-w-0 truncate">{group.heading}</span>
                                    {group.aside ? (
                                        <span className="dash-figure shrink-0 font-normal">{group.aside}</span>
                                    ) : null}
                                </CommandGroupLabel>
                                {group.columns ? (
                                    <div className="grid grid-flow-col grid-cols-2 grid-rows-6">{items}</div>
                                ) : (
                                    items
                                )}
                                {group.note ? (
                                    <div aria-hidden className="text-muted-foreground text-app-label px-2 py-1.5">
                                        {group.note}
                                    </div>
                                ) : null}
                            </CommandGroup>
                        );
                    })}
                </CommandList>
                <CommandEmpty className="flex flex-col items-center gap-1 px-2 py-12 text-center empty:hidden">
                    {/* Ours to time: results can land a render behind, so an empty list is not yet "no match". */}
                    {() =>
                        rows.length === 0 && empty !== null
                            ? (empty ?? (
                                  <span className="text-app-label text-foreground font-semibold">
                                      {copy.palette.noMatches}
                                  </span>
                              ))
                            : null
                    }
                </CommandEmpty>
                {below}
            </div>
            <CommandStatus className="sr-only">{() => said}</CommandStatus>
            <Footer active={rows.find((row) => row.value === active)} end={end} />
        </>
    );
}
