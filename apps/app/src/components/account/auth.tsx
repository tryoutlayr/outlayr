import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import ViewIcon from "@hugeicons/core-free-icons/ViewIcon";
import ViewOffIcon from "@hugeicons/core-free-icons/ViewOffIcon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useId, useState } from "react";
import type { ComponentProps, ReactNode, Ref } from "react";
import { useIntlayer } from "react-intlayer";

import { Brand } from "@/components/logo-mark";
import { Avatar } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import { Field, FieldError, FieldLabel } from "@/components/ui/field";
import { flowMotion, flowMotionFrom } from "@/components/ui/flow-motion";
import { IconButton } from "@/components/ui/icon-button";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { CodeInput } from "@/components/ui/otp-input";
import { cn } from "@/lib/utils";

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

export function HeaderWho({ children, email }: { children: ReactNode; email: string }) {
    return (
        <span className="ph-no-capture flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className="flex">
                <Avatar name={email} size={24} tone="tint" />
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
        <Field invalid={error ? true : undefined}>
            <FieldLabel>{label}</FieldLabel>
            <InputGroup size="lg">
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
    inputRef?: Ref<HTMLInputElement | null>;
    label?: ReactNode;
    onChange: (code: string) => void;
    value: string;
}) {
    const copy = useIntlayer("sign-in");
    const id = useId();
    return (
        <div className="mb-5">
            {label ? (
                <label className="text-app-label mb-2 block font-medium" htmlFor={id}>
                    {label}
                </label>
            ) : null}
            <CodeInput
                aria-describedby={error ? `${id}-error` : undefined}
                aria-label={label ? undefined : copy.code.value}
                autoFocus
                disabled={disabled}
                id={id}
                inputRef={inputRef}
                invalid={Boolean(error)}
                onChange={onChange}
                value={value}
            />
            {error ? (
                <p className="text-destructive text-app-label mt-2" id={`${id}-error`} role="alert">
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
