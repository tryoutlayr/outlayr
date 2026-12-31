import Clock01Icon from "@hugeicons/core-free-icons/Clock01Icon";
import KeyboardIcon from "@hugeicons/core-free-icons/KeyboardIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useEventListener, useWhen } from "@outlayr/shared/lifecycle";
import {
    Combobox,
    ComboboxContent,
    ComboboxInput,
    ComboboxItem,
    ComboboxItemIndicator,
    ComboboxList,
    createComboboxController,
} from "@ui-sdk/react/combobox";
import type { ComboboxProps } from "@ui-sdk/react/combobox";
import { useId, useRef, useState } from "react";
import type { KeyboardEvent, RefObject } from "react";
import { flushSync } from "react-dom";
import { useLocale } from "react-intlayer";

import { useDayLexicon, useFieldWords } from "@/components/ui/field-words";
import { isIOS } from "@/components/ui/ios";
import { ignoreWindowBlur, popupContainer, popupEdge } from "@/components/ui/popup-container";
import { highlightList } from "@/components/ui/popup-motion";
import { clockOf } from "@/lib/ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { readClockDraft } from "@/lib/typed-day";
import type { DayLexicon } from "@/lib/typed-day";

const NOW = "now";
const STEP = 15;
const SLOTS = (24 * 60) / STEP;
const BOX =
    "@container flex h-app-control w-full items-center gap-2 rounded-app-md border border-app-rule bg-app-input px-3 shadow-(--shadow-app-panel) transition-none hover:border-app-strong focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-app-focus";

interface TimeFieldProps {
    disabled?: boolean;
    error?: string;
    errorClassName?: string;
    id?: string;
    invalid?: boolean;
    label?: string;
    now?: () => number | undefined;
    onInvalid?: (invalid: boolean) => void;
    onValue: (minute: number | null) => void;
    showLabel?: boolean;
    value: number | null;
    variant?: "default" | "clock";
    zone?: string;
}

function clockFace(
    draft: { query: string | null; typing: boolean },
    query: string,
    lexicon: DayLexicon,
    canNow: boolean,
    value: number | null,
    nowMinute: number | null
) {
    const read = draft.typing ? readClockDraft(query, lexicon, canNow) : null;
    let minute = value;
    if (read?.kind === "minute") {
        const { minute: readMinute } = read;
        minute = readMinute;
    } else if (read?.kind === "now") {
        minute = nowMinute;
    }
    if (minute === null) {
        return { half: "am" as const, hour: "--", minute: "--", selected: null };
    }
    const hour24 = Math.floor(minute / 60);
    return {
        half: hour24 >= 12 ? ("pm" as const) : ("am" as const),
        hour: String(hour24 % 12 === 0 ? 12 : hour24 % 12),
        minute: String(minute % 60).padStart(2, "0"),
        selected: minute,
    };
}

function ClockBox({
    bad,
    disabled,
    face,
    id,
    input,
    label,
    labelId,
    onHalf,
    onKeyDown,
    placeholder,
    showLabel,
    words,
}: {
    bad: boolean;
    disabled: boolean;
    face: ReturnType<typeof clockFace>;
    id: string | undefined;
    input: RefObject<HTMLInputElement | null>;
    label: string | undefined;
    labelId: string;
    onHalf: (half: "am" | "pm") => void;
    onKeyDown: (event: KeyboardEvent<HTMLInputElement>) => void;
    placeholder: string;
    showLabel: boolean | undefined;
    words: ReturnType<typeof useFieldWords>;
}) {
    const halves = ["am", "pm"] as const;
    return (
        <div
            className={`h-app-control rounded-app-md border-app-rule bg-app-input hover:border-app-strong focus-within:outline-app-focus flex w-full min-w-0 items-center gap-1 border px-1 ps-2 shadow-(--shadow-app-panel) transition-none focus-within:outline-2 focus-within:outline-offset-1 ${bad ? "border-destructive" : ""} ${disabled ? "border-app-disabled text-app-muted pointer-events-none border-dashed shadow-none" : ""}`}
        >
            <div className="relative flex min-w-0 flex-1 items-center">
                <span
                    aria-hidden
                    className="pointer-events-none flex min-w-0 flex-1 items-center gap-0.5 font-mono tabular-nums"
                >
                    <span className="text-app-body rounded-app-xs min-w-6 px-0.75 py-0.5 text-center">{face.hour}</span>
                    <span className="text-muted-foreground">:</span>
                    <span className="text-app-body rounded-app-xs min-w-6 px-0.75 py-0.5 text-center">
                        {face.minute}
                    </span>
                </span>
                <ComboboxInput
                    aria-invalid={bad || undefined}
                    aria-label={showLabel === true ? undefined : label}
                    aria-labelledby={showLabel === true && label !== undefined ? labelId : undefined}
                    className="absolute inset-0 w-full min-w-0 bg-transparent opacity-0 outline-none"
                    id={id}
                    onKeyDown={onKeyDown}
                    placeholder={placeholder}
                    ref={input}
                />
            </div>
            <span className="app-track rounded-app-sm inline-flex shrink-0 gap-0.5 p-0.5">
                {halves.map((half) => {
                    const active = face.selected !== null && face.half === half;
                    return (
                        <button
                            aria-pressed={active}
                            className="app-pill-rest text-app-label text-app-ink rounded-app-xs inline-flex h-6 items-center justify-center px-1.5 uppercase"
                            data-pressed={active || undefined}
                            key={half}
                            onClick={() => onHalf(half)}
                            onMouseDown={(event) => event.preventDefault()}
                            type="button"
                        >
                            {half === "am" ? words.am[0] : words.pm[0]}
                        </button>
                    );
                })}
            </span>
        </div>
    );
}

export function TimeField({
    disabled = false,
    error,
    errorClassName,
    id,
    invalid = false,
    label,
    now,
    onInvalid,
    onValue,
    showLabel,
    value,
    variant = "default",
    zone,
}: TimeFieldProps) {
    const { locale } = useLocale();
    const words = useFieldWords();
    const lexicon = useDayLexicon(locale);
    const { clockTime } = useDisplayFormat();
    const labelId = useId();
    const clock = variant === "clock";
    const [combobox] = useState(() => createComboboxController<string>());
    const input = useRef<HTMLInputElement>(null);
    const list = useRef<HTMLDivElement>(null);
    const [trackList] = useState(() => (node: HTMLDivElement | null) => {
        const stop = highlightList(node);
        list.current = node;
        let height = 0;
        // The first tap opens the list and the keyboard, which then takes room and would cut the marked time off.
        const room = new ResizeObserver(() => {
            const marked = node?.querySelector("[data-highlighted]");
            const before = height;
            height = node?.clientHeight ?? 0;
            if (node && marked) {
                const end = marked.getBoundingClientRect().bottom - node.getBoundingClientRect().top;
                // One that was out of view already was scrolled there.
                if (end > height && end <= before) {
                    node.scrollTop += end - height;
                }
            }
        });
        if (node && isIOS) {
            room.observe(node);
        }
        return () => {
            room.disconnect();
            list.current = null;
            stop?.();
        };
    });
    const typedOpen = useRef(false);
    const format = (minute: number | null) => (minute === null ? "" : clockTime(clockOf(minute)));
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState<{ invalid: boolean; query: string | null; typing: boolean }>(() => ({
        invalid: false,
        query: null,
        typing: false,
    }));
    const [nowMinute, setNowMinute] = useState<number | null>(() => now?.() ?? null);
    const query = draft.query ?? format(value);
    const markInvalid = (next: boolean) => {
        setDraft((last) => ({ ...last, invalid: next }));
        onInvalid?.(next);
    };
    useWhen(open, () => {
        input.current?.focus();
        // A list that typing opened starts unmarked, so Enter commits the text and not a slot.
        if (!typedOpen.current && value !== null) {
            combobox.highlight(clockOf(value));
        }
    });
    const times = Array.from({ length: SLOTS }, (_, index) => clockOf(index * STEP));
    if (value !== null && !times.includes(clockOf(value))) {
        times.push(clockOf(value));
        times.sort();
    }
    const slots = nowMinute === null ? times : [NOW, ...times];
    const pick = (minute: number) => {
        // The parent's onValue can save at once, so its invalid flag must clear before that runs.
        setDraft({ invalid: false, query: null, typing: false });
        onInvalid?.(false);
        onValue(minute);
    };
    const pickNow = () => {
        const minute = now?.();
        if (minute === undefined) {
            return false;
        }
        setNowMinute(minute);
        pick(minute);
        return true;
    };
    const commitTyped = (): "committed" | "rejected" | "unchanged" => {
        if (!draft.typing) {
            return "unchanged";
        }
        const read = readClockDraft(query, lexicon, now !== undefined);
        if (read.kind === "now") {
            if (pickNow()) {
                return "committed";
            }
            markInvalid(true);
            return "rejected";
        }
        if (read.kind !== "minute") {
            markInvalid(true);
            return "rejected";
        }
        if (read.minute === value) {
            return "unchanged";
        }
        pick(read.minute);
        return "committed";
    };
    const commitNow = (): "committed" | "rejected" | "unchanged" => {
        let outcome: "committed" | "rejected" | "unchanged" = "unchanged";
        flushSync(() => {
            outcome = commitTyped();
        });
        return outcome;
    };
    // A native listener on the form runs before the event reaches React's root, so stopping it there
    // keeps onSubmit from saving a time the field refused. Capture runs before any bubble handler.
    useEventListener(
        (listener) => {
            const form = input.current?.form;
            if (form === null || form === undefined) {
                return () => undefined;
            }
            form.addEventListener("submit", listener, true);
            return () => form.removeEventListener("submit", listener, true);
        },
        (event: Event) => {
            if (disabled || !draft.typing) {
                return;
            }
            const read = readClockDraft(query, lexicon, now !== undefined);
            if (read.kind === "empty" || read.kind === "invalid") {
                event.preventDefault();
                event.stopPropagation();
                markInvalid(true);
                input.current?.focus();
                return;
            }
            // The parent's onSubmit runs later in this same dispatch, so the draft must land before it reads.
            if (commitNow() === "rejected") {
                event.preventDefault();
                event.stopPropagation();
                input.current?.focus();
            }
        }
    );
    const rest = () => {
        setDraft({ invalid: false, query: null, typing: false });
        onInvalid?.(false);
        setOpen(false);
    };
    const change: ComboboxProps<string>["onOpenChange"] = (next, details) => {
        if (next) {
            // An emptied box asks for the list like any typing; the blank is an error to fix, so it stays closed.
            if (details.reason === "input-change" && input.current?.value === "") {
                details.cancel();
                return;
            }
            typedOpen.current = details.reason === "input-change";
            setOpen(true);
            setNowMinute(now?.() ?? null);
            if (!typedOpen.current) {
                input.current?.select();
            }
            return;
        }
        // Leaving the field commits the draft; picking an item or Escape already settled it.
        const leaving = details.reason === "focus-out" || details.reason === "outside-press";
        if (leaving && commitTyped() === "rejected") {
            // Unreadable text stays in the box, with its error, until it is fixed or Escaped. Only the list goes.
            setOpen(false);
            return;
        }
        rest();
    };
    const pickSlot = (slot: string) => {
        if (slot === NOW) {
            pickNow();
            return;
        }
        const [hours = 0, minutes = 0] = slot.split(":").map(Number);
        pick(hours * 60 + minutes);
    };
    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.key === " " && open && query === "") {
            // No time starts with a space, so in an empty box it picks the highlighted slot, as Enter does.
            event.preventDefault();
            const slot = combobox.getHighlighted();
            if (slot !== null) {
                pickSlot(slot);
                rest();
            }
            return;
        }
        if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            // Arrows only move through the list; the typed draft is still the value.
            if (!open && value !== null) {
                // Prevented, so the kit does not open on the first or last slot: ours opens on the selected one.
                event.preventDefault();
                combobox.setOpen(true);
            } else if (open && combobox.getHighlighted() === (event.key === "ArrowUp" ? slots[0] : slots.at(-1))) {
                // Past either end the mark leaves the list, so Enter is back to committing the typed text.
                event.preventDefault();
                combobox.highlight(null);
            }
            return;
        }
        if (event.key === "Escape") {
            setDraft({ invalid: false, query: null, typing: false });
            onInvalid?.(false);
            if (!open && value !== null) {
                // With the list closed, Escape on a set time ends here, as it did on Base UI: the pane or dialog
                // around the field would close on it, and the Escape that closed the list is often pressed twice.
                event.stopPropagation();
            }
            return;
        }
        if (event.key !== "Enter") {
            return;
        }
        // A highlighted slot is the list's pick; Enter belongs to the list while one is active.
        if (combobox.getHighlighted() !== null) {
            return;
        }
        if (!draft.typing) {
            if (open) {
                // The kit leaves the list open on an Enter that has nothing to pick.
                event.preventDefault();
                rest();
            }
            return;
        }
        // Prevented, so the kit leaves this Enter alone and the form is not submitted by it.
        event.preventDefault();
        if (commitTyped() !== "rejected") {
            rest();
        }
    };
    const bad = invalid || draft.invalid || error !== undefined;
    const message = draft.invalid ? words.clockError : error;
    const zoneLabel = zone?.includes("/") ? (zone.split("/").at(-1)?.replaceAll("_", " ") ?? zone) : zone;
    const face = clockFace(draft, query, lexicon, now !== undefined, value, nowMinute);
    const setHalf = (half: "am" | "pm") => {
        const base = face.selected ?? value ?? nowMinute ?? 0;
        const nextHour = (Math.floor(base / 60) % 12) + (half === "pm" ? 12 : 0);
        pick(nextHour * 60 + (base % 60));
    };
    const field = (
        <div className="min-w-0">
            <Combobox
                controller={combobox}
                disabled={disabled}
                filter={false}
                onOpenChange={(next, details) => ignoreWindowBlur(change)(next, details)}
                onQueryChange={(next, details) => {
                    if (details.reason !== "input-change") {
                        // A close asks for the selected label back. The draft decides the text, so the ask is refused.
                        details.cancel();
                        return;
                    }
                    const read = readClockDraft(next, lexicon, now !== undefined);
                    const unreadable = read.kind === "empty" || read.kind === "invalid";
                    setDraft({ invalid: unreadable, query: next, typing: true });
                    onInvalid?.(unreadable);
                    // Typed text unmarks the list and sends it back to the top, so Enter commits the text.
                    combobox.highlight(null);
                    list.current?.scrollTo({ top: 0 });
                    if (next === "") {
                        // Clearing the text closes the list; the blank stays visible and blocks save.
                        setOpen(false);
                    }
                }}
                onValueChange={(next, details) => {
                    if (next === null) {
                        // An emptied box asks to clear the time; the blank stays an error instead.
                        details.cancel();
                        return;
                    }
                    if (next === NOW) {
                        // Now is a command and never the value, so the kit hears that its ask was refused.
                        details.cancel();
                    }
                    pickSlot(next);
                }}
                open={open}
                query={query}
                value={value === null ? null : clockOf(value)}
            >
                {clock ? (
                    <ClockBox
                        bad={bad}
                        disabled={disabled}
                        face={face}
                        id={id}
                        input={input}
                        label={label}
                        labelId={labelId}
                        onHalf={setHalf}
                        onKeyDown={onKeyDown}
                        placeholder={words.addTime}
                        showLabel={showLabel}
                        words={words}
                    />
                ) : (
                    <div
                        className={`${BOX} ${bad ? "border-destructive" : ""} ${disabled ? "border-app-disabled text-app-muted pointer-events-none border-dashed shadow-none" : ""}`}
                    >
                        <HugeiconsIcon className="text-app-muted flex-none" icon={Clock01Icon} size={16} />
                        <ComboboxInput
                            aria-invalid={bad || undefined}
                            aria-label={label}
                            className="text-app-body text-app-ink w-19 shrink-0 bg-transparent font-mono tabular-nums outline-none"
                            id={id}
                            onKeyDown={onKeyDown}
                            placeholder={words.addTime}
                            ref={input}
                        />
                        {zoneLabel ? (
                            <span className="text-app-label text-app-muted hidden min-w-0 truncate @min-[11rem]:block">
                                {zoneLabel}
                            </span>
                        ) : null}
                    </div>
                )}
                <ComboboxContent
                    align="start"
                    className="app-shell app-glass ph-no-capture flex max-h-72 w-[max(var(--anchor-width),12rem)] flex-col p-1 supports-[-webkit-touch-callout:none]:max-h-[min(18rem,var(--room-height))]"
                    collisionPadding={popupEdge}
                    container={popupContainer}
                    sideOffset={4}
                >
                    <ComboboxList
                        className="min-h-0 flex-1 overflow-y-auto overscroll-contain"
                        onPointerLeave={(event) => {
                            // The kit keeps the last slot crossed, and Enter would save it over the typed time.
                            if (event.pointerType !== "touch") {
                                combobox.highlight(null);
                            }
                        }}
                        ref={trackList}
                    >
                        {slots.map((item) => {
                            const text = item === NOW ? format(nowMinute) : clockTime(item);
                            return (
                                <ComboboxItem
                                    className="rounded-app-sm text-app-label flex h-8 cursor-default items-center gap-2 px-2 font-mono tabular-nums outline-none select-none"
                                    key={item}
                                    label={text}
                                    value={item}
                                >
                                    <span className="flex-1 truncate">{item === NOW ? words.now : text}</span>
                                    {item === NOW ? (
                                        <span className="text-app-muted text-app-label">{text}</span>
                                    ) : null}
                                    <ComboboxItemIndicator className="flex-none">
                                        <HugeiconsIcon icon={Tick02Icon} size={14} />
                                    </ComboboxItemIndicator>
                                </ComboboxItem>
                            );
                        })}
                    </ComboboxList>
                    <div className="bg-app-rule my-1 h-px" />
                    <div className="text-app-caption text-app-muted flex items-center gap-2 px-2 py-1.5">
                        <HugeiconsIcon className="flex-none" icon={KeyboardIcon} size={14} />
                        <span>{words.timeHint}</span>
                    </div>
                </ComboboxContent>
            </Combobox>
            {message ? (
                <p
                    className={`text-destructive mt-1 ${errorClassName ?? (clock ? "text-app-label" : "text-app-caption")}`}
                >
                    {message}
                </p>
            ) : null}
        </div>
    );
    if (showLabel === true && label !== undefined) {
        return (
            <div className="flex min-w-0 flex-col gap-2">
                <span className="text-app-body text-app-ink font-medium" id={labelId}>
                    {label}
                </span>
                {field}
            </div>
        );
    }
    return field;
}
