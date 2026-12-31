import { reportAffiliateSignup } from "@outlayr/shared/affiliate";
import { useMirror } from "@outlayr/shared/lifecycle";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import { useRef, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { AuthFailure, authRequest, failureKey } from "@/lib/account";
import type { FailureKey } from "@/lib/account";
import { authClient } from "@/lib/auth-client";
import { rememberSignIn } from "@/lib/launch-analytics";
import type { SignInMethod } from "@/lib/launch-analytics";

import { SiteLink } from "../site-link";
import { TextField } from "../ui/text-field";
import { AuthHead, AuthSplit, BackLink, CodeField, Divider, PasswordField } from "./auth";
import { CODE_LENGTH } from "./code";
import { AppleGlyph, GoogleGlyph } from "./provider-icons";

const MIN_PASSWORD_LENGTH = 8;
const SHOW_AFTER_MS = 400;
const SHOW_AT_LEAST_MS = 300;
const EMAIL_ADDRESS = /^[^\s@]+@[^\s@]+\.[^\s@]+$/u;

type Step = "create" | "reset" | "sign-in" | "verify";
type Action = "create" | "other" | "reset" | "sign-in" | "verify";

// A failure with no field on the current step, like a refused sign-in right after a reset, shows as a notice instead.
const STEP_FIELDS: Record<Step, ReadonlySet<FailureKey>> = {
    create: new Set(["email"]),
    reset: new Set(["code"]),
    "sign-in": new Set(["credentials", "email"]),
    verify: new Set(["code"]),
};

const signInWithEmail = Effect.fn("SignIn.signIn")(function* signInWithEmail(
    email: string,
    password: string,
    onDone: (method: SignInMethod) => void
) {
    yield* authRequest(() => authClient.signIn.email({ email, password }));
    onDone("email");
});

const createAccount = Effect.fn("SignIn.create")(function* createAccount(
    email: string,
    password: string,
    onVerified: () => void
) {
    yield* authRequest(() => authClient.signUp.email({ email, name: "", password }));
    onVerified();
});

const verifyEmail = Effect.fn("SignIn.verify")(function* verifyEmail(
    email: string,
    otp: string,
    onDone: (method: SignInMethod) => void
) {
    yield* authRequest(() => authClient.emailOtp.verifyEmail({ email, otp }));
    yield* Effect.promise(() => reportAffiliateSignup(email)).pipe(Effect.ignoreCause);
    onDone("email");
});

const resendVerificationCode = Effect.fn("SignIn.resendVerification")(function* resendVerificationCode(
    email: string,
    onSent: () => void
) {
    yield* authRequest(() => authClient.emailOtp.sendVerificationOtp({ email, type: "email-verification" }));
    onSent();
});

const requestPasswordReset = Effect.fn("SignIn.requestReset")(function* requestPasswordReset(
    email: string,
    setSendingCode: (sending: boolean) => void,
    onSent: () => void
) {
    if (!email) {
        return yield* new AuthFailure({ code: "INVALID_EMAIL" });
    }
    let shownAt: number | null = null;
    const label = yield* Effect.forkChild(
        Effect.gen(function* showLabelProgram() {
            shownAt = yield* Clock.currentTimeMillis;
            setSendingCode(true);
        }).pipe(Effect.delay(SHOW_AFTER_MS))
    );
    const hide = Fiber.interrupt(label).pipe(
        Effect.andThen(
            Effect.suspend(() => {
                if (shownAt === null) {
                    return Effect.void;
                }
                const hideAt = shownAt + SHOW_AT_LEAST_MS;
                return Clock.currentTimeMillis.pipe(
                    Effect.flatMap((now) =>
                        Effect.forkDetach(
                            Effect.sync(() => setSendingCode(false)).pipe(Effect.delay(Math.max(0, hideAt - now)))
                        )
                    )
                );
            })
        )
    );
    yield* authRequest(() => authClient.emailOtp.requestPasswordReset({ email })).pipe(Effect.ensuring(hide));
    onSent();
});

const resendResetCode = Effect.fn("SignIn.resendReset")(function* resendResetCode(email: string, onSent: () => void) {
    yield* authRequest(() => authClient.emailOtp.requestPasswordReset({ email }));
    onSent();
});

const resetPassword = Effect.fn("SignIn.reset")(function* resetPassword(
    email: string,
    otp: string,
    password: string,
    onDone: (method: SignInMethod) => void
) {
    yield* authRequest(() => authClient.emailOtp.resetPassword({ email, otp, password }));
    yield* authRequest(() => authClient.signIn.email({ email, password }));
    onDone("email");
});

export function SignInFlow({ onDone, target }: { onDone: (method: SignInMethod) => void; target: string }) {
    const copy = useIntlayer("sign-in");
    const [step, setStep] = useState<Step>("sign-in");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [code, setCode] = useState("");
    const [pending, setPending] = useState<Action | null>(null);
    const busy = pending !== null;
    const [error, setError] = useState<FailureKey | null>(null);
    const [resent, setResent] = useState(false);
    const [sendingCode, setSendingCode] = useState(false);
    const [fromCreate, setFromCreate] = useState(false);
    const emailInput = useRef<HTMLInputElement>(null);
    const passwordInput = useRef<HTMLInputElement>(null);
    const codeInput = useRef<HTMLInputElement>(null);
    const [focusTo, setFocusTo] = useState<{ key: FailureKey } | null>(null);

    // After the render, so the field already says why it is invalid when a screen reader lands on it.
    useMirror([focusTo], ([request]) => {
        const fields: Partial<Record<FailureKey, HTMLElement | null>> = {
            code: codeInput.current,
            credentials: passwordInput.current,
            email: emailInput.current,
        };
        if (request) {
            fields[request.key]?.focus();
        }
        return undefined;
    });

    const go = (next: Step, viaCreate = false) => {
        setError(null);
        setResent(false);
        setCode("");
        setPassword("");
        setFromCreate(viaCreate);
        setStep(next);
    };

    const fail = (key: FailureKey) => {
        setError(key);
        setFocusTo({ key });
    };

    const run = (program: Effect.Effect<void, AuthFailure>, action: Action = "other") => {
        setError(null);
        setPending(action);
        Effect.runFork(
            program.pipe(
                Effect.catchTags({ AuthFailure: (failure) => Effect.sync(() => fail(failureKey(failure))) }),
                Effect.ensuring(Effect.sync(() => setPending(null)))
            )
        );
    };

    const social = (provider: "apple" | "google") => {
        rememberSignIn(provider);
        run(authRequest(() => authClient.signIn.social({ callbackURL: target, provider })));
    };

    const signIn = (event: FormEvent) => {
        event.preventDefault();
        if (busy) {
            return;
        }
        run(
            signInWithEmail(email, password, onDone).pipe(
                Effect.catchIf(
                    (failure) => failure.code === "EMAIL_NOT_VERIFIED",
                    () => Effect.sync(() => go("verify"))
                )
            ),
            "sign-in"
        );
    };

    const create = (event: FormEvent) => {
        event.preventDefault();
        if (busy) {
            return;
        }
        if (!EMAIL_ADDRESS.test(email)) {
            fail("email");
            return;
        }
        run(
            createAccount(email, password, () => go("verify", true)),
            "create"
        );
    };

    const verify = (otp: string) => {
        if (!busy) {
            run(verifyEmail(email, otp, onDone), "verify");
        }
    };

    const resendVerification = () =>
        run(
            resendVerificationCode(email, () => {
                setCode("");
                setResent(true);
                setFocusTo({ key: "code" });
            })
        );

    const requestReset = () => run(requestPasswordReset(email, setSendingCode, () => go("reset")));

    const resendReset = () =>
        run(
            resendResetCode(email, () => {
                setCode("");
                setResent(true);
                setFocusTo({ key: "code" });
            })
        );

    const reset = (event: FormEvent) => {
        event.preventDefault();
        if (busy) {
            return;
        }
        run(resetPassword(email, code, password, onDone), "reset");
    };

    const newPasswordReady = password.length >= MIN_PASSWORD_LENGTH;
    const genericOf = () => {
        switch (step) {
            case "create": {
                return copy.unknownCreate;
            }
            case "reset": {
                return copy.unknownReset;
            }
            case "verify": {
                return copy.unknownVerify;
            }
            default: {
                return copy.failures.unknown;
            }
        }
    };
    const shownFailure = error === null ? null : copy.failures[error].value;
    const failure = error === "unknown" ? genericOf().value : shownFailure;
    const band =
        error !== null && !STEP_FIELDS[step].has(error) ? (
            <FormError className={step === "verify" ? "mb-4" : "mb-1"}>{failure}</FormError>
        ) : null;
    const fieldFailure = (key: FailureKey) => (error === key ? failure : undefined);
    const label = (action: Action, idle: ReactNode, working: ReactNode) => (pending === action ? working : idle);
    // A native disable drops focus to the page; pending, the button stays focusable and the handler ignores presses.
    const sendable = (action: Action, ready: boolean) => ({
        "aria-busy": pending === action,
        "aria-disabled": pending === action || undefined,
        className: "w-full aria-disabled:opacity-50",
        disabled: (busy && pending !== action) || !ready,
    });
    const forgotRow = (
        <div className="-mt-1 flex min-h-6 items-center">
            {sendingCode ? (
                <output className="text-muted-foreground text-app-label">{copy.sendingCode}</output>
            ) : (
                <Button
                    className="h-auto px-0 font-medium"
                    disabled={busy}
                    look="panel"
                    onClick={requestReset}
                    size="sm"
                    type="button"
                    variant="link"
                >
                    {copy.forgot}
                </Button>
            )}
        </div>
    );
    const resendRow = (onResend: () => void) => (
        <p className="text-muted-foreground text-app-label mt-3">
            {copy.noCode}{" "}
            <Button
                className="h-auto px-0 align-baseline font-medium"
                disabled={busy}
                look="panel"
                onClick={onResend}
                size="sm"
                type="button"
                variant="link"
            >
                {resent ? copy.resent : copy.resend}
            </Button>
        </p>
    );

    if (step === "create") {
        return (
            <AuthSplit
                anchored
                actions={
                    <Button
                        disabled={busy}
                        look="panel"
                        onClick={() => go("sign-in")}
                        size="sm"
                        type="button"
                        variant="ghost"
                    >
                        {copy.signIn}
                    </Button>
                }
                footer={<Agreement />}
                step={step}
            >
                <AuthHead title={copy.createTitle} />
                <form className="flex flex-col gap-4" onSubmit={create}>
                    <div data-flow-key="email">
                        <TextField
                            autoComplete="email"
                            error={fieldFailure("email")}
                            inputMode="email"
                            label={copy.email}
                            onChange={(event) => setEmail(event.target.value.trim())}
                            readOnly={busy}
                            ref={emailInput}
                            size="lg"
                            value={email}
                        />
                    </div>
                    <div data-flow-key="password">
                        <PasswordField
                            autoComplete="new-password"
                            label={copy.password}
                            onChange={(event) => setPassword(event.target.value)}
                            placeholder={copy.passwordHint.value}
                            value={password}
                        />
                    </div>
                    {band}
                    <Button
                        {...sendable("create", Boolean(email) && newPasswordReady)}
                        look="panel"
                        size="lg"
                        type="submit"
                    >
                        {label("create", copy.createAccount, copy.creating)}
                    </Button>
                </form>
            </AuthSplit>
        );
    }

    if (step === "verify") {
        return (
            <AuthSplit anchored step={step}>
                <BackLink disabled={busy} label={copy.back.value} onClick={() => go("sign-in")} />
                <AuthHead
                    body={(fromCreate ? copy.signupSent : copy.codeSent)({
                        email: <span className="text-foreground font-medium">{email}</span>,
                    })}
                    title={copy.verifyTitle}
                />
                <CodeField
                    error={fieldFailure("code")}
                    inputRef={codeInput}
                    label={copy.codeLabel}
                    onChange={(next) => {
                        // A keystroke past six digits normalizes back to the same code; resending it burns an attempt.
                        if (next === code) {
                            return;
                        }
                        setCode(next);
                        if (error === "code") {
                            setError(null);
                        }
                        if (next.length === CODE_LENGTH) {
                            verify(next);
                        }
                    }}
                    value={code}
                />
                {band}
                <Button
                    {...sendable("verify", code.length === CODE_LENGTH)}
                    look="panel"
                    onClick={() => verify(code)}
                    size="lg"
                    type="button"
                >
                    {label("verify", copy.verify, copy.verifying)}
                </Button>
                {resendRow(resendVerification)}
            </AuthSplit>
        );
    }

    if (step === "reset") {
        return (
            <AuthSplit anchored step={step}>
                <BackLink disabled={busy} label={copy.back.value} onClick={() => go("sign-in")} />
                <AuthHead body={copy.resetBody({ email })} title={copy.resetTitle} />
                <form className="flex flex-col gap-4" onSubmit={reset}>
                    <CodeField
                        error={fieldFailure("code")}
                        inputRef={codeInput}
                        label={copy.codeLabel}
                        onChange={(next) => {
                            setCode(next);
                            if (error === "code") {
                                setError(null);
                            }
                        }}
                        value={code}
                    />
                    <div data-flow-key="password">
                        <PasswordField
                            autoComplete="new-password"
                            label={copy.newPassword}
                            onChange={(event) => setPassword(event.target.value)}
                            placeholder={copy.passwordHint.value}
                            value={password}
                        />
                    </div>
                    {band}
                    <Button
                        {...sendable("reset", code.length === CODE_LENGTH && newPasswordReady)}
                        look="panel"
                        size="lg"
                        type="submit"
                    >
                        {label("reset", copy.setPassword, copy.saving)}
                    </Button>
                </form>
                {resendRow(resendReset)}
            </AuthSplit>
        );
    }

    return (
        <AuthSplit anchored footer={<Agreement />} step={step}>
            <AuthHead title={copy.title} />
            <SocialRow disabled={busy} onApple={() => social("apple")} onGoogle={() => social("google")} />
            <Divider>{copy.or}</Divider>
            <form className="flex flex-col gap-4" onSubmit={signIn}>
                <div data-flow-key="email">
                    <TextField
                        autoComplete="email"
                        error={fieldFailure("email")}
                        inputMode="email"
                        label={copy.email}
                        onChange={(event) => setEmail(event.target.value.trim())}
                        readOnly={busy}
                        ref={emailInput}
                        size="lg"
                        value={email}
                    />
                </div>
                <div data-flow-key="password">
                    <PasswordField
                        autoComplete="current-password"
                        error={fieldFailure("credentials")}
                        label={copy.password}
                        onChange={(event) => setPassword(event.target.value)}
                        ref={passwordInput}
                        value={password}
                    />
                </div>
                {forgotRow}
                {band}
                <Button {...sendable("sign-in", Boolean(email && password))} look="panel" size="lg" type="submit">
                    {label("sign-in", copy.signIn, copy.signingIn)}
                </Button>
            </form>
            <p className="text-muted-foreground text-app-label mt-4 flex flex-wrap items-baseline justify-center gap-x-1.5 text-center">
                {copy.newTo}
                <Button
                    className="text-foreground h-auto px-0 font-medium"
                    disabled={busy}
                    look="panel"
                    onClick={() => go("create")}
                    size="sm"
                    type="button"
                    variant="link"
                >
                    {copy.createAccount}
                </Button>
            </p>
        </AuthSplit>
    );
}

function SocialRow({ disabled, onApple, onGoogle }: { disabled: boolean; onApple: () => void; onGoogle: () => void }) {
    const copy = useIntlayer("sign-in");
    return (
        <div className="grid grid-cols-2 gap-2.5">
            <Button
                aria-label={copy.apple.value}
                className="w-full"
                disabled={disabled}
                look="panel"
                onClick={onApple}
                size="lg"
                type="button"
                variant="outline"
            >
                <AppleGlyph />
                <span>{copy.appleShort}</span>
            </Button>
            <Button
                aria-label={copy.google.value}
                className="w-full"
                disabled={disabled}
                look="panel"
                onClick={onGoogle}
                size="lg"
                type="button"
                variant="outline"
            >
                <GoogleGlyph />
                <span>{copy.googleShort}</span>
            </Button>
        </div>
    );
}

function Agreement() {
    const copy = useIntlayer("sign-in");
    return (
        <p className="text-muted-foreground text-app-caption">
            {copy.agreement({
                privacy: (
                    <SiteLink className="text-foreground underline underline-offset-2" to="/privacy">
                        {copy.privacy}
                    </SiteLink>
                ),
                terms: (
                    <SiteLink className="text-foreground underline underline-offset-2" to="/terms">
                        {copy.terms}
                    </SiteLink>
                ),
            })}
        </p>
    );
}
