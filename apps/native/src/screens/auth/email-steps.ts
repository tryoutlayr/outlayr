import * as Cause from "effect/Cause";
import * as Schema from "effect/Schema";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { useState } from "react";

import type { EmailSignInRoute } from "@/components/account/provider-sign-in-buttons";
import { isCodeFailure, signInFailureDetail, signInFailureMessage } from "@/domain/account";
import { useLanguage, useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { SILENT } from "@/state/atom-command";
import {
    checkResetCodeCommand,
    EmailAuthError,
    requestPasswordResetCommand,
    resetPasswordCommand,
    sendVerificationOtpCommand,
    signInEmailCommand,
    signUpEmailCommand,
    verifyEmailCommand,
} from "@/state/auth-flow-commands";
import { useAtomAction } from "@/state/use-atom-action";

type AuthClient = NonNullable<typeof authClient>;

const STEPS = ["email", "sign-in", "create", "verify", "reset", "new-password"] as const;
type Step = (typeof STEPS)[number];
const isStep = Schema.is(Schema.Literals(STEPS));

export const CODE_LENGTH = 6;
const MIN_PASSWORD_LENGTH = 8;
const PLAUSIBLE_EMAIL = /^\S+@\S+\.\S+$/;

export interface Flow {
    client: AuthClient;
    email: string;
    route: EmailSignInRoute;
}

/** Each step is the same route again with other params, so the caller only draws the one these name. */
export function useEmailFlow(route: EmailSignInRoute): { flow: Flow; otp: string; step: Step } | null {
    const params = useLocalSearchParams<{ email?: string; otp?: string; step?: string }>();
    if (authClient === null) {
        return null;
    }
    return {
        flow: { client: authClient, email: params.email ?? "", route },
        otp: params.otp ?? "",
        step: isStep(params.step) ? params.step : "email",
    };
}

function goTo(route: EmailSignInRoute, step: Step, email: string, otp?: string) {
    const params = { email: email.trim(), step };
    router.push({ params: otp === undefined ? params : { ...params, otp }, pathname: route });
}

function useFetchOptions() {
    const { language } = useLanguage();
    return { headers: { "accept-language": language } };
}

function failedOnCode(failed: Cause.Cause<unknown>): boolean {
    const failure = Cause.squash(failed);
    return isCodeFailure(failure instanceof EmailAuthError ? failure.cause : failure);
}

function useRequest<Tag extends string>() {
    const t = useTranslation();
    const [busy, setBusy] = useState<Tag | null>(null);
    const [error, setError] = useState<string | null>(null);
    const run = (tag: Tag, fire: () => void) => {
        if (busy !== null) {
            return;
        }
        setError(null);
        setBusy(tag);
        fire();
    };
    const handlers = {
        onFailure: (failed: Cause.Cause<unknown>) => {
            const failure = Cause.squash(failed);
            const cause = failure instanceof EmailAuthError ? failure.cause : failure;
            console.warn("[outlayr] email sign-in failed", signInFailureDetail(cause));
            setError(signInFailureMessage(cause, t));
        },
        onSettled: () => setBusy(null),
    };
    return { busy, error, handlers, run };
}

export function useEmailStep({ email: givenEmail, route }: Flow) {
    const t = useTranslation();
    const [email, setEmail] = useState(givenEmail);
    const [error, setError] = useState<string | null>(null);

    const submit = () => {
        if (!PLAUSIBLE_EMAIL.test(email.trim())) {
            setError(t("auth.email.error.email"));
            return;
        }
        setError(null);
        goTo(route, "sign-in", email);
    };

    return { email, error, ready: email.trim() !== "", setEmail, submit };
}

export function useSignInStep({ client, email, route }: Flow) {
    const fetchOptions = useFetchOptions();
    const { busy, error, handlers, run } = useRequest<"sign-in" | "forgot">();
    const [password, setPassword] = useState("");
    const signIn = useAtomAction(
        signInEmailCommand,
        {
            ...handlers,
            onSuccess: (outcome) => {
                if (outcome === "verify") {
                    goTo(route, "verify", email);
                }
            },
        },
        SILENT
    );
    const requestReset = useAtomAction(
        requestPasswordResetCommand,
        { ...handlers, onSuccess: () => goTo(route, "reset", email) },
        SILENT
    );

    return {
        busy,
        changeEmail: () => router.back(),
        create: () => goTo(route, "create", email),
        error,
        forgot: () => run("forgot", () => requestReset({ client, email, fetchOptions })),
        password,
        setPassword,
        submit: () => run("sign-in", () => signIn({ client, email, fetchOptions, password })),
    };
}

export function useCreateStep({ client, email, route }: Flow) {
    const fetchOptions = useFetchOptions();
    const { busy, error, handlers, run } = useRequest<"create">();
    const [password, setPassword] = useState("");
    const signUp = useAtomAction(
        signUpEmailCommand,
        { ...handlers, onSuccess: () => goTo(route, "verify", email) },
        SILENT
    );

    return {
        busy,
        error,
        password,
        ready: password.length >= MIN_PASSWORD_LENGTH,
        setPassword,
        submit: () => run("create", () => signUp({ client, email, fetchOptions, password })),
    };
}

export interface CodeStep {
    busy: "code" | "resend" | null;
    code: string;
    complete: (code: string) => void;
    error: string | null;
    resend: () => void;
    resent: boolean;
    setCode: (code: string) => void;
}

export function useVerifyStep({ client, email }: Flow): CodeStep {
    const fetchOptions = useFetchOptions();
    const { busy, error, handlers, run } = useRequest<"code" | "resend">();
    const [code, setCode] = useState("");
    const [resent, setResent] = useState(false);
    const verifyEmail = useAtomAction(
        verifyEmailCommand,
        {
            ...handlers,
            onFailure: (failed) => {
                handlers.onFailure(failed);
                setCode("");
            },
        },
        SILENT
    );
    const sendOtp = useAtomAction(
        sendVerificationOtpCommand,
        { ...handlers, onSuccess: () => setResent(true) },
        SILENT
    );

    return {
        busy,
        code,
        complete: (otp) => run("code", () => verifyEmail({ client, email, fetchOptions, otp })),
        error,
        resend: () =>
            run("resend", () => {
                setResent(false);
                sendOtp({ client, email, fetchOptions });
            }),
        resent,
        setCode,
    };
}

export function useResetCodeStep({ client, email, route }: Flow): CodeStep {
    const fetchOptions = useFetchOptions();
    const { busy, error, handlers, run } = useRequest<"code" | "resend">();
    const [code, setCode] = useState("");
    const [resent, setResent] = useState(false);
    const checkCode = useAtomAction(
        checkResetCodeCommand,
        {
            ...handlers,
            onFailure: (failed) => {
                handlers.onFailure(failed);
                setCode("");
            },
            onSuccess: (otp) => {
                // The new-password step can come back here for a fresh code.
                setCode("");
                goTo(route, "new-password", email, otp);
            },
        },
        SILENT
    );
    const requestReset = useAtomAction(
        requestPasswordResetCommand,
        { ...handlers, onSuccess: () => setResent(true) },
        SILENT
    );

    return {
        busy,
        code,
        complete: (otp) => run("code", () => checkCode({ client, email, fetchOptions, otp })),
        error,
        resend: () =>
            run("resend", () => {
                setResent(false);
                requestReset({ client, email, fetchOptions });
            }),
        resent,
        setCode,
    };
}

/** The reset itself opens no session, so the new password signs in straight after. */
export function useNewPasswordStep({ client, email }: Flow, otp: string) {
    const fetchOptions = useFetchOptions();
    const { busy, error, handlers, run } = useRequest<"reset" | "resend">();
    const [password, setPassword] = useState("");
    const [codeFailed, setCodeFailed] = useState(false);
    const resetPassword = useAtomAction(
        resetPasswordCommand,
        {
            ...handlers,
            onFailure: (failed) => {
                handlers.onFailure(failed);
                // The code this step holds never changes, so a later network error or 429 must not hide the way out.
                if (failedOnCode(failed)) {
                    setCodeFailed(true);
                }
            },
        },
        SILENT
    );
    const navigation = useNavigation();
    // The reset step sits right below, since a checked code is the only way here. Already back there, popping again
    // would leave it.
    const requestReset = useAtomAction(
        requestPasswordResetCommand,
        { ...handlers, onSuccess: () => navigation.isFocused() && router.back() },
        SILENT
    );

    return {
        busy,
        codeFailed,
        error,
        password,
        ready: password.length >= MIN_PASSWORD_LENGTH,
        resend: () => run("resend", () => requestReset({ client, email, fetchOptions })),
        setPassword,
        submit: () => run("reset", () => resetPassword({ client, email, fetchOptions, otp, password })),
    };
}
