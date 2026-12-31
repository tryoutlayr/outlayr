import {
    createOTPInputController,
    OTPInput,
    OTPInputGroup,
    OTPInputSeparator,
    OTPInputSlot,
} from "@ui-sdk/react/otp-input";
import type { OTPInputState } from "@ui-sdk/react/otp-input";
import { useImperativeHandle, useRef, useState } from "react";
import type { ClipboardEvent, ComponentProps, Ref } from "react";

import { cn } from "@/lib/utils";

export const CODE_LENGTH = 6;

const HALVES = [
    [0, 1, 2],
    [3, 4, 5],
] as const;
const NON_DIGITS = /\D/gu;
const WHOLE_CODE = /\b\d{6}\b/u;
// What the kit reads out of a paste by itself. Its dashes stop at U+2015.
const PLAIN_CODE = /^[\s\p{Nd}\-\u2010-\u2015]*$/u;

/** The ring and caret on the slot the next digit goes to. It stays mounted, so it travels instead of jumping. */
function Cursor({ invalid, state }: { invalid: boolean; state: OTPInputState }) {
    const active = state.slots.findIndex((slot) => slot.active);
    const index = active === -1 ? Math.min(state.value.length, CODE_LENGTH - 1) : active;
    return (
        <span
            aria-hidden="true"
            className={cn(
                "rounded-app-md outline-app-focus pointer-events-none absolute inset-y-0 left-0 flex w-[calc((100%-60px)/6)] items-center justify-center outline-2 outline-offset-1 transition-[translate,opacity] duration-(--duration-app-settle) ease-(--ease-app-settle)",
                active === -1 && "opacity-0"
            )}
            // A slot and its gap, and past the dash its 12px and one more gap.
            style={{ translate: `calc(${index} * (100% + 8px) + ${index > 2 ? 20 : 0}px)` }}
        >
            <span
                className={cn(
                    "h-6 w-0.5 rounded-full transition-opacity duration-(--duration-app-press)",
                    invalid ? "bg-destructive" : "bg-app-tint",
                    !state.slots[index]?.hasFakeCaret && "opacity-0"
                )}
            />
        </span>
    );
}

type CodeInputProps = Pick<
    ComponentProps<typeof OTPInput>,
    "aria-describedby" | "aria-label" | "autoFocus" | "disabled" | "id"
> & {
    inputRef?: Ref<HTMLInputElement | null>;
    invalid?: boolean;
    onChange: (code: string) => void;
    value: string;
};

/** A six digit code, one slot per digit, over a single input that messages can fill. */
export function CodeInput({ inputRef, invalid = false, onChange, value, ...props }: CodeInputProps) {
    const root = useRef<HTMLDivElement>(null);
    const [controller] = useState(createOTPInputController);
    useImperativeHandle<HTMLInputElement | null, HTMLInputElement | null>(
        inputRef,
        () => root.current?.querySelector("input") ?? null
    );
    // The kit drops a paste with any letter in it, like the whole sentence of the email.
    const pasteSentence = (event: ClipboardEvent) => {
        const text = event.clipboardData.getData("text/plain");
        if (PLAIN_CODE.test(text)) {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        const plain = text.normalize("NFKC");
        // "It expires in 5 minutes" has a digit too, so a run of six wins over all of them together.
        const digits = WHOLE_CODE.exec(plain)?.[0] ?? plain.replaceAll(NON_DIGITS, "").slice(0, CODE_LENGTH);
        if (digits !== "" && digits !== value) {
            controller.setValue(digits, { reason: "paste" });
        }
    };
    return (
        <OTPInput
            ref={root}
            aria-invalid={invalid || undefined}
            className={cn(
                "text-app-ink data-disabled:text-muted-foreground data-disabled:opacity-60",
                // iOS draws handles around the selected last digit, a grey line here. They go where the clear text
                // goes. So would the bubble that offers to paste, which only an unfinished code gets.
                value.length === CODE_LENGTH && "supports-[-webkit-touch-callout:none]:[&_input]:-indent-10"
            )}
            controller={controller}
            maxLength={CODE_LENGTH}
            onPasteCapture={pasteSentence}
            onValueChange={(next, { cancel, event }) => {
                // On a full code the last slot is selected, so one digit too many would replace it and verify again.
                const extra =
                    value.length === CODE_LENGTH &&
                    next.length === CODE_LENGTH &&
                    next.slice(0, -1) === value.slice(0, -1) &&
                    event instanceof InputEvent &&
                    event.data?.length === 1;
                if (extra) {
                    cancel();
                    return;
                }
                onChange(next);
            }}
            value={value}
            {...props}
        >
            {(state) => (
                <OTPInputGroup className="relative grid grid-cols-[repeat(3,minmax(0,1fr))_12px_repeat(3,minmax(0,1fr))] gap-2">
                    {HALVES.map((half, side) => [
                        side === 1 ? (
                            <OTPInputSeparator className="flex items-center" key="dash">
                                <span className="bg-muted-foreground/50 h-0.5 w-full" />
                            </OTPInputSeparator>
                        ) : null,
                        ...half.map((index) => (
                            <OTPInputSlot
                                className={cn(
                                    "bg-app-input rounded-app-md text-app-figure flex h-13 items-center justify-center border font-mono font-medium tabular-nums",
                                    invalid ? "border-destructive" : "border-input"
                                )}
                                index={index}
                                key={index}
                            />
                        )),
                    ])}
                    <Cursor invalid={invalid} state={state} />
                </OTPInputGroup>
            )}
        </OTPInput>
    );
}
