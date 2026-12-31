import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import ViewOffIcon from "@hugeicons/core-free-icons/ViewOffIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Avatar } from "panelui-web/avatar";
import { useId, useState } from "react";
import type { ComponentProps, CSSProperties, ReactNode, Ref } from "react";
import { useIntlayer } from "react-intlayer";

import { Brand } from "@/components/logo-mark";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { flowMotion, flowMotionFrom } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { cn } from "@/lib/utils";

import { CODE_LENGTH, normalizeCode } from "./code";
import { LedgerPreview } from "./ledger-preview";

const stepMotion = flowMotionFrom("auth");

export function AuthSplit({
    actions,
    anchored = false,
    children,
    footer,
    panel,
    panelOnCompact = false,
    rail = true,
    step,
}: {
    actions?: ReactNode;
    /** Error lines grow the form downward instead of re-centring it, so the heading stays put. */
    anchored?: boolean;
    children: ReactNode;
    footer?: ReactNode;
    panel?: ReactNode;
    /** A comparison or plan belongs under the form on a phone; a sample ledger only decorates the desktop rail. */
    panelOnCompact?: boolean;
    /** An outcome with no context of its own reads better as one centred column. */
    rail?: boolean;
    step?: string;
}) {
    return (
        <div
            className={cn(
                "app-shell bg-app-bg text-foreground max-lg:[&_input]:text-app-field! grid min-h-dvh",
                rail && "lg:grid-cols-2"
            )}
        >
            <div className="flex min-h-dvh min-w-0 flex-col px-4 sm:px-5 lg:min-h-0 lg:px-11">
                <header
                    className="flex min-h-16 shrink-0 flex-wrap items-center gap-3 pt-6 pb-2 lg:min-h-19 lg:pt-9"
                    ref={flowMotion}
                >
                    <Brand className="mr-auto" />
                    {actions}
                </header>
                <main className={cn("flex flex-1", anchored ? "items-start" : "items-center")}>
                    <div
                        className={cn(
                            "w-full max-w-100 min-w-0 py-10 wrap-anywhere max-sm:py-8",
                            // The top a sign-in form of about 30rem gets when centred between the header and footer.
                            anchored ? "mx-auto mt-[max(0px,calc(50dvh-20rem))]" : "m-auto"
                        )}
                    >
                        <div key={step} ref={stepMotion}>
                            {children}
                        </div>
                    </div>
                </main>
                <div className="flex min-h-18 shrink-0 items-center py-4 pb-[calc(1.25rem+env(safe-area-inset-bottom))] lg:pb-6">
                    <div className="mx-auto w-full max-w-100" ref={flowMotion}>
                        {footer}
                    </div>
                </div>
            </div>
            {rail ? (
                <aside
                    aria-hidden={!panelOnCompact}
                    className={cn(
                        "border-app-rule bg-app-bg lg:bg-app-rail min-w-0 border-t px-4 py-10 sm:px-5 lg:items-center lg:justify-center lg:border-t-0 lg:border-l lg:px-11 lg:py-12 xl:px-16",
                        panelOnCompact ? "block lg:flex" : "hidden lg:flex"
                    )}
                >
                    <div className="mx-auto w-full max-w-130 min-w-0 wrap-anywhere">{panel ?? <LedgerPreview />}</div>
                </aside>
            ) : null}
        </div>
    );
}

export function AuthHead({ body, title }: { body?: ReactNode; title: ReactNode }) {
    return (
        <div className="mb-7">
            <h1 className="text-app-figure font-semibold tracking-tight [word-break:auto-phrase]">{title}</h1>
            {body ? <p className="text-muted-foreground text-app-body mt-2">{body}</p> : null}
        </div>
    );
}

export function BackLink({ disabled, label, onClick }: { disabled?: boolean; label: string; onClick: () => void }) {
    return (
        <Button
            className="text-muted-foreground mb-5 -ml-1.5 h-7 gap-1.5 px-1.5"
            disabled={disabled}
            look="panel"
            onClick={onClick}
            size="sm"
            type="button"
            variant="ghost"
        >
            <HugeiconsIcon icon={ArrowLeft01Icon} size={16} strokeWidth={2} />
            {label}
        </Button>
    );
}

type AvatarVars = CSSProperties & { "--avatar-color": string; "--avatar-size": string };

const tintAvatarStyle = (size: number): AvatarVars => ({
    "--avatar-color": "var(--color-app-tint)",
    "--avatar-size": `${size}px`,
});

const TINT_INITIALS =
    "flex-none [&_[data-slot=avatar-face]>span]:bg-[color-mix(in_oklab,var(--avatar-color)_24%,var(--color-app-group))] [&_[data-slot=avatar-face]>span]:text-[color-mix(in_oklab,var(--avatar-color),var(--foreground)_40%)] [&_[data-slot=avatar-face]>span]:text-app-caption [&_[data-slot=avatar-face]>span]:tracking-normal [&_[data-slot=avatar-face]]:after:hidden";

export function TintAvatar({ name, size = 24 }: { name: string; size?: number }) {
    return <Avatar className={TINT_INITIALS} name={name} style={tintAvatarStyle(size)} />;
}

export function HeaderWho({ children, email }: { children: ReactNode; email: string }) {
    return (
        <span className="ph-no-capture flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex">
                <TintAvatar name={email} />
            </span>
            <span className="text-muted-foreground text-app-label min-w-0 wrap-anywhere">{children}</span>
        </span>
    );
}

export function PasswordField({
    error,
    label,
    ...input
}: Omit<ComponentProps<typeof InputGroupInput>, "type"> & { error?: ReactNode; label: ReactNode }) {
    const copy = useIntlayer("sign-in");
    const [shown, setShown] = useState(false);
    return (
        <Field invalid={error ? true : undefined} look="panel">
            <FieldLabel>{label}</FieldLabel>
            <InputGroup size="lg" variant="panel">
                <InputGroupInput {...input} type={shown ? "text" : "password"} />
                <InputGroupAddon align="inline-end">
                    <IconButton
                        className="text-muted-foreground"
                        icon={shown ? ViewOffIcon : ViewIcon}
                        label={shown ? copy.hide.value : copy.show.value}
                        onClick={() => setShown(!shown)}
                        size="sm"
                    />
                </InputGroupAddon>
            </InputGroup>
            <FieldError>{error}</FieldError>
        </Field>
    );
}

const FIRST_SLOTS = [0, 1, 2] as const;
const LAST_SLOTS = [3, 4, 5] as const;

export function CodeField({
    disabled = false,
    error,
    inputRef,
    label,
    onChange,
    value,
}: {
    disabled?: boolean;
    error?: ReactNode;
    inputRef?: Ref<HTMLInputElement>;
    label?: ReactNode;
    onChange: (code: string) => void;
    value: string;
}) {
    const copy = useIntlayer("sign-in");
    const id = useId();
    const [focused, setFocused] = useState(false);
    const active = Math.min(value.length, CODE_LENGTH - 1);
    const slotTone = (slot: number) => {
        const ring = focused && slot === active;
        if (error) {
            return ring ? "border-app-warn ring-app-warn/30 ring-3" : "border-app-warn";
        }
        return ring ? "border-app-tint ring-app-tint/30 ring-3" : "border-input";
    };
    const slot = (index: number) => (
        <span
            className={`bg-app-input rounded-app-md text-app-figure flex h-13 items-center justify-center border font-mono font-medium tabular-nums ${slotTone(index)}`}
            key={index}
        >
            {value.charAt(index)}
        </span>
    );
    return (
        <div className="mb-5">
            {label ? (
                <label className="text-app-label mb-2 block font-medium" htmlFor={id}>
                    {label}
                </label>
            ) : null}
            <div className={`relative ${disabled ? "text-muted-foreground opacity-60" : ""}`}>
                <div
                    aria-hidden="true"
                    className="grid grid-cols-[repeat(3,minmax(0,1fr))_12px_repeat(3,minmax(0,1fr))] gap-2"
                >
                    {FIRST_SLOTS.map(slot)}
                    <span className="text-muted-foreground text-app-heading flex items-center justify-center font-mono">
                        -
                    </span>
                    {LAST_SLOTS.map(slot)}
                </div>
                <input
                    aria-describedby={error ? `${id}-error` : undefined}
                    aria-invalid={error ? true : undefined}
                    aria-label={label ? undefined : copy.code.value}
                    autoComplete="one-time-code"
                    autoFocus
                    id={id}
                    className="text-app-field absolute inset-0 w-full cursor-text opacity-0 disabled:cursor-default"
                    disabled={disabled}
                    inputMode="numeric"
                    onBlur={() => setFocused(false)}
                    onChange={(event) => onChange(normalizeCode(event.target.value))}
                    onFocus={() => setFocused(true)}
                    ref={inputRef}
                    value={value}
                />
            </div>
            {error ? (
                <p className="text-app-warn text-app-label mt-2" id={`${id}-error`} role="alert">
                    {error}
                </p>
            ) : null}
        </div>
    );
}

export function Divider({ children }: { children: ReactNode }) {
    return (
        <p className="text-muted-foreground text-app-caption before:bg-border after:bg-border my-5 flex items-center gap-3 before:h-px before:flex-1 after:h-px after:flex-1">
            {children}
        </p>
    );
}

/** A desktop-only context panel beside a form: the thing being connected, shared or bought. */
export function ContextPanel({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div
            className={cn(
                "app-rise-in border-app-rule bg-app-group rounded-app-2xl flex w-full flex-col border p-6",
                className
            )}
        >
            {children}
        </div>
    );
}
