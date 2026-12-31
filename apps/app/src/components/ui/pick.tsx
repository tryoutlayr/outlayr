import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import {
    Select,
    SelectContent as SelectPopup,
    SelectEmpty,
    SelectGroup,
    SelectGroupLabel,
    SelectInput,
    SelectItem,
    SelectList,
    SelectStatus,
    SelectTrigger,
    SelectValue,
} from "@ui-sdk/react/select";
import { Button } from "panelui-web/button";
import { useId, useState } from "react";
import type { KeyboardEvent, ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { GlassBackdrop } from "@/components/ui/glass";
import { ignoreWindowBlur, popupContainer, popupEdge } from "@/components/ui/popup-container";
import { highlightList, popupMotion } from "@/components/ui/popup-motion";
import { SelectContent } from "@/components/ui/select-content";
import { pickMarkRange, pickMatches as matches } from "@/lib/pick-match";
import { cn } from "@/lib/utils";

const SEARCH_FROM = 8;
// Import and onboarding set their own heights. Let the content raise that floor for long labels.
const TRIGGER =
    "h-app-control min-h-min min-w-0 shrink px-3 py-1 text-start text-app-label font-normal whitespace-normal";
// A short list opens from a field of its own. A searchable one opens from a Button.
const FIELD =
    "group/select-trigger inline-flex cursor-pointer items-center gap-2 rounded-lg outline-none transition-[background-color,border-color,box-shadow,color] duration-150 select-none focus-visible:ring-[3px] focus-visible:ring-ring/30 data-disabled:cursor-not-allowed data-disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*=size-])]:size-4";
const POPUP =
    "app-shell app-list ph-no-capture transition-none bg-app-float border border-app-strong rounded-app-lg shadow-(--shadow-app-popover) flex max-h-(--room-height) min-w-[min(var(--anchor-width),var(--room-width))] max-w-[min(20rem,var(--room-width))] flex-col overflow-hidden p-1 outline-none";
const OPTION =
    "data-disabled:text-app-muted data-disabled:pointer-events-none data-highlighted:bg-(--color-app-highlight) data-highlighted:text-app-ink flex cursor-default items-center gap-2 rounded-app-sm py-0.75 text-app-body outline-none select-none";
const SEARCH_ROW =
    "border-app-rule text-app-muted -mx-1 -mt-1 mb-1 flex h-app-control shrink-0 items-center gap-2 border-b px-3";
const FOOTER =
    "border-app-rule text-app-label text-app-muted -mx-1 -mb-1 mt-1 flex h-app-control shrink-0 items-center gap-2 border-t px-2";
const LIST = "max-h-[min(18rem,var(--room-height))] min-h-0 overflow-y-auto overscroll-contain";

export interface PickOption {
    icon?: ReactNode;
    label: string;
    /** The language the label is written in, so a row keeps its own script. */
    lang?: string;
    /** The parent category's name, set on subcategories. */
    parent?: string;
    secondary?: string;
    balance?: string;
    /** What the trigger reads when the label is too long for one, such as a currency code. */
    short?: string;
    archived?: boolean;
    disabled?: boolean;
    value: string;
}

export interface PickGroup {
    label: string;
    total?: string;
    negative?: boolean;
    options: readonly PickOption[];
}

type Source = { options: readonly PickOption[]; groups?: never } | { groups: readonly PickGroup[]; options?: never };

interface Selection {
    value: string | null;
    onPick: (value: string) => void;
}

interface PickBase {
    align?: "start" | "end";
    bare?: boolean;
    /** Classes for the trigger, when a caller needs it to fill its column. */
    className?: string;
    /** Both popup variants render in a portal outside the caller's layout. */
    contentClassName?: string;
    /** The noun the footer counts, when it is not the plain "n of total". */
    countUnit?: "currency";
    disabled?: boolean;
    /** A label for a controlled value that the current options do not hold. */
    fallbackLabel?: string;
    /** The id of the trigger, when a visible label points at it. */
    id?: string;
    invalid?: boolean;
    /** The id of the visible label that names this trigger. */
    labelledBy?: string;
    /** The localized noun in the no-match line: "No category called ...". */
    noun?: string;
    onCreate?: (query: string) => void;
    placeholder?: string;
    quiet?: boolean;
    searchLabel?: string;
    triggerRef?: RefObject<HTMLButtonElement | null>;
}

export type PickProps = PickBase & Source & Selection;

function Marked({ label, query }: { label: string; query: string }) {
    const range = pickMarkRange(label, query);
    if (range === null) {
        return label;
    }
    return (
        <>
            {label.slice(0, range.start)}
            <mark className="bg-transparent font-semibold text-inherit">{label.slice(range.start, range.end)}</mark>
            {label.slice(range.end)}
        </>
    );
}

/** A field shows both directions, as a native select does. A quiet one shows one, and turns it over while open. */
function FieldChevron({ quiet }: { quiet: boolean }) {
    return (
        <span
            aria-hidden
            className={cn(
                "text-muted-foreground flex",
                quiet &&
                    "transition-transform duration-200 group-data-open/select-trigger:rotate-180 motion-reduce:transition-none"
            )}
        >
            <svg
                fill="none"
                stroke="currentColor"
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth="2"
                viewBox="0 0 24 24"
            >
                <path d={quiet ? "m6 9 6 6 6-6" : "m7 15 5 5 5-5M7 9l5-5 5 5"} />
            </svg>
        </span>
    );
}

function Row({
    option,
    query,
    selected,
    ticked,
}: {
    option: PickOption;
    query: string;
    selected: boolean;
    ticked: boolean;
}) {
    const searching = query.trim() !== "";
    const secondary = searching && option.parent ? option.parent : option.secondary;
    let balanceTone = "text-app-muted";
    if (selected) {
        balanceTone = "text-app-ink";
    }
    if (option.balance?.startsWith("-")) {
        balanceTone = "text-app-spend";
    }
    return (
        <SelectItem
            className={cn(OPTION, option.parent && !searching ? "ps-7 pe-2" : "px-2")}
            data-row={secondary ? "two" : undefined}
            disabled={option.disabled}
            value={option.value}
        >
            {option.icon}
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span
                    className={cn("min-w-0 wrap-anywhere whitespace-normal", option.archived && "text-app-muted")}
                    lang={option.lang}
                >
                    <Marked label={option.label} query={query} />
                </span>
                {secondary ? (
                    <span className="text-app-caption text-app-muted min-w-0 wrap-anywhere whitespace-normal">
                        <Marked label={secondary} query={query} />
                    </span>
                ) : null}
            </span>
            {option.balance ? (
                <span className={cn("text-app-caption flex-none font-mono tabular-nums", balanceTone)}>
                    {option.balance}
                </span>
            ) : null}
            {ticked ? (
                <span className="text-app-tint ms-auto flex-none">
                    <HugeiconsIcon icon={Tick02Icon} size={16} />
                </span>
            ) : (
                <span className="size-4 flex-none" />
            )}
        </SelectItem>
    );
}

function triggerClasses(quiet: boolean, align: "start" | "end") {
    if (!quiet) {
        return cn(TRIGGER, "app-pick-trigger aria-invalid:border-destructive w-full justify-start");
    }
    return cn(
        TRIGGER,
        "text-muted-foreground data-open:bg-accent data-open:text-accent-foreground active:not-disabled:scale-100",
        align === "start" ? "-ms-2 me-0" : "-me-2 ml-auto"
    );
}

/** One select. Past eight options it gains a search field, a count and, where the caller creates, a create row. */
export function Pick({
    align = "end",
    bare = false,
    className,
    contentClassName,
    countUnit,
    disabled = false,
    fallbackLabel,
    groups: grouped,
    id,
    invalid = false,
    labelledBy,
    noun,
    onCreate,
    onPick,
    options: flat,
    placeholder,
    quiet = false,
    searchLabel,
    triggerRef,
    value,
}: PickProps) {
    const copy = useIntlayer("dashboard-shell").pick;
    const generated = useId();
    const [open, setOpen] = useState(false);
    const [query, setQuery] = useState("");
    const triggerId = id ?? generated;
    const groups: readonly PickGroup[] = grouped ?? [{ label: "", options: flat ?? [] }];
    const options = groups.flatMap((group) => group.options);
    const search = options.length > SEARCH_FROM;
    const selected = options.find((option) => option.value === value) ?? null;
    const text = selected?.short ?? selected?.label ?? fallbackLabel ?? placeholder;
    const needle = query.trim();
    const empty = !options.some((option) => matches(option, query));
    const create =
        onCreate && needle !== ""
            ? () => {
                  onCreate(needle);
                  setOpen(false);
              }
            : undefined;
    const row = (option: PickOption) => (
        <Row
            key={option.value}
            option={option}
            query={query}
            selected={option.value === value}
            // A searchable list never ticked a row it could not choose.
            ticked={option.value === value && !(search && option.disabled)}
        />
    );
    const rows =
        needle === ""
            ? groups.map((group, index) => (
                  <SelectGroup className="flex flex-col" key={group.label === "" ? index : group.label}>
                      {group.label === "" ? null : (
                          <SelectGroupLabel className="text-app-caption text-app-ink flex min-h-7 items-baseline gap-2 px-2 pt-2 font-medium wrap-anywhere whitespace-normal">
                              <span className="min-w-0 flex-1 wrap-anywhere whitespace-normal">{group.label}</span>
                              {group.total ? (
                                  <span
                                      className={cn(
                                          "text-app-caption ms-auto shrink-0 text-right font-mono font-normal tabular-nums",
                                          group.negative ? "text-app-spend" : "text-app-muted"
                                      )}
                                  >
                                      {group.total}
                                  </span>
                              ) : null}
                          </SelectGroupLabel>
                      )}
                      {group.options.map(row)}
                  </SelectGroup>
              ))
            : options.map(row);
    const trigger = {
        "aria-invalid": invalid || undefined,
        "aria-labelledby": labelledBy === undefined ? undefined : `${labelledBy} ${triggerId}`,
        id: triggerId,
        ref: triggerRef,
    };
    const keyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        // Safari ends a composition before its Enter arrives, and only the key code still tells them apart.
        const composing = event.nativeEvent.isComposing || event.keyCode === 229;
        if (event.key === "Enter" && !composing && create && empty) {
            event.preventDefault();
            create();
        }
    };
    return (
        <Select
            disabled={disabled}
            filter={(item, typed) => options.some((option) => option.value === item.value && matches(option, typed))}
            items={options.map((option) => ({ disabled: option.disabled, label: option.label, value: option.value }))}
            // A short list stopped at its ends, a searchable one went round.
            loop={search}
            modal={!search}
            onOpenChange={ignoreWindowBlur((next, details) => {
                // Escape empties the search first, and closes the list once it is empty.
                if (!next && details.reason === "escape-key" && query !== "") {
                    setQuery("");
                    return;
                }
                setOpen(next);
            })}
            onQueryChange={setQuery}
            onValueChange={(next, details) => {
                // A searchable pick's trigger was a plain button: letters typed on it chose nothing.
                if (next !== null && !(search && details.reason === "list-navigation")) {
                    onPick(next);
                }
            }}
            open={open}
            query={query}
            value={value}
        >
            {search ? (
                <SelectTrigger
                    {...trigger}
                    className={cn(triggerClasses(quiet, align), className)}
                    // The button rules in index.css key on the button's own slot, which the kit's would replace.
                    render={(props) => <Button {...props} data-slot="button" variant={quiet ? "ghost" : "outline"} />}
                >
                    {selected?.icon}
                    <span
                        className="min-w-0 flex-1 wrap-anywhere whitespace-normal"
                        data-placeholder={selected === null ? "" : undefined}
                    >
                        {text}
                    </span>
                    {bare ? null : (
                        <HugeiconsIcon className="text-app-muted ms-auto shrink-0" icon={ArrowDown01Icon} size={16} />
                    )}
                </SelectTrigger>
            ) : (
                <SelectTrigger
                    {...trigger}
                    className={cn(
                        FIELD,
                        quiet
                            ? "hover:bg-accent hover:text-foreground justify-between"
                            : "text-foreground border-input bg-background hover:bg-accent/40 data-open:border-ring dark:bg-input/30 border shadow-xs",
                        triggerClasses(quiet, align),
                        className
                    )}
                >
                    {selected?.icon}
                    <SelectValue
                        className="data-placeholder:text-muted-foreground/80 flex min-w-0 flex-1 items-center gap-2 overflow-hidden text-start wrap-anywhere text-ellipsis whitespace-normal"
                        placeholder={placeholder}
                    >
                        {text ?? ""}
                    </SelectValue>
                    {bare ? null : <FieldChevron quiet={quiet} />}
                </SelectTrigger>
            )}
            {search ? (
                <SelectPopup
                    align={align}
                    className={cn(POPUP, contentClassName)}
                    collisionPadding={popupEdge}
                    container={popupContainer}
                    ref={popupMotion}
                    sideOffset={6}
                >
                    <GlassBackdrop />
                    <div className={SEARCH_ROW}>
                        <HugeiconsIcon className="shrink-0" icon={Search01Icon} size={16} />
                        <SelectInput
                            aria-label={searchLabel ?? copy.search.value}
                            className="text-app-body text-app-ink placeholder:text-app-muted h-full min-w-0 flex-1 bg-transparent outline-none pointer-coarse:text-base"
                            onKeyDown={keyDown}
                            placeholder={searchLabel ?? copy.search.value}
                        />
                    </div>
                    <SelectEmpty className="flex flex-col">
                        <div aria-hidden className="px-2 pt-1.5">
                            <div className="bg-app-ghost rounded-app-xs mb-2 h-2 w-3/5 opacity-50" />
                            <div className="bg-app-ghost rounded-app-xs h-2 w-2/5 opacity-50" />
                        </div>
                        <p className="text-app-label text-app-muted px-2 py-1.5">
                            {noun === undefined
                                ? copy.noneCalled({ query: needle })
                                : copy.noneNoun({ noun, query: needle })}
                        </p>
                    </SelectEmpty>
                    {empty && create ? (
                        <div className="flex flex-col">
                            <div className="border-app-rule bg-app-rule -mx-1 my-1 h-px" />
                            <button
                                className="text-app-body min-h-app-control-sm rounded-app-sm flex cursor-default items-center gap-2 px-2 text-left outline-none select-none hover:bg-(--color-app-highlight)"
                                onClick={create}
                                type="button"
                            >
                                <HugeiconsIcon className="text-app-muted" icon={Add01Icon} size={16} />
                                {copy.create({ query: needle })}
                            </button>
                        </div>
                    ) : null}
                    <SelectList ref={highlightList} className={LIST}>
                        {rows}
                    </SelectList>
                    <div className={FOOTER}>
                        <SelectStatus className="font-mono tabular-nums">
                            {(state) =>
                                (countUnit === "currency" ? copy.currencyCount : copy.count)({
                                    done: String(state.count),
                                    total: String(options.length),
                                })
                            }
                        </SelectStatus>
                    </div>
                </SelectPopup>
            ) : (
                <SelectContent align={quiet ? align : "start"} className={contentClassName}>
                    {rows}
                </SelectContent>
            )}
        </Select>
    );
}
