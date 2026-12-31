import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowHorizontalIcon from "@hugeicons/core-free-icons/ArrowHorizontalIcon";
import MinusSignIcon from "@hugeicons/core-free-icons/MinusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnUnmount } from "@outlayr/shared/lifecycle";
import {
    NumberInput as NumberInputPrimitive,
    NumberInputControl,
    NumberInputDecrement,
    NumberInputGroup,
    NumberInputIncrement,
    NumberInputScrubArea,
    NumberInputScrubAreaCursor,
} from "@ui-sdk/react/number-input";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { cn } from "@/lib/utils";

const WHOLE = { maximumFractionDigits: 0, useGrouping: false } as const;
const DIGITS = /^\s*\d*\s*$/u;
const STEP =
    "text-app-ink not-data-disabled:hover:bg-app-hover data-disabled:text-muted-foreground/60 flex w-9 shrink-0 cursor-pointer items-center justify-center outline-none data-disabled:cursor-default max-sm:w-11";

/** Whether a number field's text is one its form can save. */
type DraftState = "corrected" | "open" | "saveable";

// Longer than a double click, which must not save a number that has only just appeared.
const SEEN_MS = 600;

interface Correction {
    asked: boolean;
    field: HTMLInputElement | null;
    listening: AbortController;
    /** When the press now asking began: never for the one that corrected, null when it sent no event of its own. */
    pressedAt: number | null;
    shownAt: number;
}

/** Scrolls a field into view and says whether it had to. */
function reveal(field: HTMLElement) {
    const { top } = field.getBoundingClientRect();
    field.scrollIntoView({ behavior: "instant", block: "nearest" });
    return field.getBoundingClientRect().top !== top;
}

/**
 * Holds a form's save while its number field shows text that is not its value. Enter, blur or the save itself
 * corrects the text, and only a press that begins once the corrected number has been seen can save it.
 */
export function useNumberDraft() {
    const open = useRef(false);
    const correction = useRef<Correction>(null);
    const report = (state: DraftState, field: HTMLInputElement | null = null) => {
        open.current = state === "open";
        correction.current?.listening.abort();
        correction.current = null;
        if (state === "corrected") {
            const listening = new AbortController();
            const now = performance.now();
            const next: Correction = { asked: false, field, listening, pressedAt: -Infinity, shownAt: now };
            correction.current = next;
            const press = (event: Event) => {
                const repeated = event instanceof KeyboardEvent && event.repeat;
                next.pressedAt = repeated ? -Infinity : performance.now();
            };
            window.addEventListener("pointerdown", press, { capture: true, signal: listening.signal });
            window.addEventListener("keydown", press, { capture: true, signal: listening.signal });
        }
    };
    const held = () => {
        // A screen reader's click moves no focus, and leaving the field is what corrects it.
        if (open.current && document.activeElement instanceof HTMLElement) {
            document.activeElement.blur();
        }
        const { current } = correction;
        if (!current) {
            return open.current;
        }
        const early = (current.pressedAt ?? performance.now()) - current.shownAt < SEEN_MS;
        const hidden = !current.asked && current.field !== null && reveal(current.field);
        if (hidden) {
            current.shownAt = performance.now();
        }
        current.asked = true;
        current.pressedAt = null;
        if (early || hidden) {
            // A screen reader says the number, and the ring shows what the press waits for.
            current.field?.focus();
            return true;
        }
        return false;
    };
    return { held, report };
}

// The kit reads "1.5" as 15 where the point groups thousands, and rounds it elsewhere. Neither is what was typed.
function refuseNonDigits(event: InputEvent) {
    if (event.data !== null && !DIGITS.test(event.data)) {
        event.preventDefault();
    }
}

// React's own onBeforeInput is another event, which a paste does not reach.
function digitsOnly(root: HTMLDivElement | null) {
    root?.addEventListener("beforeinput", refuseNonDigits, true);
    return () => root?.removeEventListener("beforeinput", refuseNonDigits, true);
}

interface NumberFieldProps {
    autoFocus?: boolean;
    className?: string;
    error: ReactNode;
    label: ReactNode;
    max: number;
    min: number;
    onDraft: (state: DraftState, field?: HTMLInputElement | null) => void;
    onValue: (value: number) => void;
    value: number;
}

/** A whole number between two bounds, with its label. The label steps the value when a mouse drags it. */
export function NumberField({
    autoFocus,
    className,
    error,
    label,
    max,
    min,
    onDraft,
    onValue,
    value,
}: NumberFieldProps) {
    const { decrease, increase } = useIntlayer("fields");
    const { locale } = useLocale();
    const [draft, setDraft] = useState<"empty" | "outside" | null>(null);
    const control = useRef<HTMLInputElement>(null);
    const settle = (state: DraftState) => {
        setDraft(null);
        onDraft(state, control.current);
    };
    const correct = () => {
        if (draft !== null) {
            settle("corrected");
        }
    };
    const type = (text: string) => {
        const typed = text.trim();
        const next = Number(typed);
        // Text a script or an extension sets never went through `refuseNonDigits`.
        if (typed !== "" && DIGITS.test(typed) && next >= min && next <= max) {
            settle("saveable");
            return;
        }
        setDraft(typed === "" ? "empty" : "outside");
        onDraft("open", control.current);
    };
    // A step or End can bring back the value the field already had, which the kit shows without a change. A screen
    // reader's step happens in the click itself, so its text is there only once React has rendered.
    const reread = () =>
        queueMicrotask(() => {
            if (draft !== null && control.current) {
                type(control.current.value);
            }
        });
    // A field that leaves the form takes its unfinished number with it.
    useOnUnmount(() => onDraft("saveable"));
    const invalid = draft === "outside";
    return (
        <Field className={cn("min-w-0 gap-1.5", className)} data-invalid={invalid ? true : undefined}>
            <NumberInputPrimitive
                ref={digitsOnly}
                className="flex min-w-0 flex-col gap-1.5"
                format={WHOLE}
                locale={locale}
                max={max}
                min={min}
                onClick={reread}
                onKeyUp={reread}
                onPointerUp={reread}
                onValueChange={(next, details) => {
                    // An empty field has no value yet. The kit puts the last one back on Enter and blur.
                    if (next === null || !Number.isInteger(next)) {
                        details.cancel();
                        return;
                    }
                    if (details.reason !== "input-change" && details.reason !== "input-commit") {
                        settle("saveable");
                    }
                    onValue(next);
                }}
                value={value}
            >
                <NumberInputScrubArea
                    className="group/scrub flex w-fit touch-auto! items-center gap-2 pointer-fine:cursor-ew-resize"
                    // A finger on the label is scrolling the form.
                    onPointerDown={(event) => (event.pointerType === "touch" ? event.preventDefault() : undefined)}
                    pixelsPerStep={8}
                >
                    <FieldLabel className={cn("cursor-[inherit]", invalid && "text-app-warn")}>{label}</FieldLabel>
                    <HugeiconsIcon
                        aria-hidden
                        className="text-muted-foreground group-data-scrubbing/scrub:text-app-tint hidden pointer-fine:block"
                        icon={ArrowHorizontalIcon}
                        size={14}
                        strokeWidth={1.8}
                    />
                    <NumberInputScrubAreaCursor className="text-app-ink z-50">
                        <HugeiconsIcon aria-hidden icon={ArrowHorizontalIcon} size={18} strokeWidth={2} />
                    </NumberInputScrubAreaCursor>
                </NumberInputScrubArea>
                <NumberInputGroup
                    className={cn(
                        // The look of an input group, with a step at each end.
                        "border-app-rule bg-app-input has-[input:focus-visible]:outline-app-focus h-app-control rounded-app-md divide-app-rule flex min-w-0 items-stretch divide-x overflow-hidden border shadow-(--shadow-app-panel) has-[input:focus-visible]:outline-2 has-[input:focus-visible]:outline-offset-1",
                        invalid && "border-app-warn"
                    )}
                >
                    <NumberInputDecrement aria-label={decrease.value} className={STEP}>
                        <HugeiconsIcon aria-hidden icon={MinusSignIcon} size={14} strokeWidth={2} />
                    </NumberInputDecrement>
                    <NumberInputControl
                        ref={control}
                        aria-invalid={invalid || undefined}
                        autoFocus={autoFocus}
                        // The app paints an invalid input's own border, which here is only one of two dividers.
                        className="border-app-rule! text-app-body text-app-ink w-0 min-w-0 flex-1 bg-transparent text-center font-mono tabular-nums outline-none"
                        onBlur={correct}
                        onChange={(event) => type(event.target.value)}
                        onKeyDown={(event) => (event.key === "Enter" ? correct() : undefined)}
                    />
                    <NumberInputIncrement aria-label={increase.value} className={STEP}>
                        <HugeiconsIcon aria-hidden icon={Add01Icon} size={14} strokeWidth={2} />
                    </NumberInputIncrement>
                </NumberInputGroup>
            </NumberInputPrimitive>
            {invalid ? <FieldError>{error}</FieldError> : null}
        </Field>
    );
}
