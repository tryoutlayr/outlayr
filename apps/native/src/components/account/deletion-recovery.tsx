import { RegistryContext } from "@effect/atom-react/RegistryContext";
import AlertCircleIcon from "@hugeicons-pro/core-stroke-rounded/AlertCircleIcon";
import CheckmarkCircle02Icon from "@hugeicons-pro/core-stroke-rounded/CheckmarkCircle02Icon";
import SmartPhone01Icon from "@hugeicons-pro/core-stroke-rounded/SmartPhone01Icon";
import UserCheck01Icon from "@hugeicons-pro/core-stroke-rounded/UserCheck01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import * as Cause from "effect/Cause";
import { Button } from "panelui-native/components/button";
import { use, useState } from "react";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { Text } from "@/components/text";
import { deletionRecoveryAtom } from "@/contexts/local-data-context";
import type { RecoveryStage } from "@/contexts/local-data-context";
import { isSignInCancellation, signInFailureMessage } from "@/domain/account";
import { useLongWait } from "@/hooks/use-long-wait";
import { useLanguage, useTranslation } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { useCloudSocketDown } from "@/lib/convex";
import { RecoveryAccountMismatch } from "@/lib/device-reset-recovery";
import { ProviderSignInError } from "@/lib/provider-sign-in";
import type { SignInRequest } from "@/lib/provider-sign-in";
import { SecureStorageError } from "@/lib/secure-storage";
import { SILENT } from "@/state/atom-command";
import { EmailAuthError, signInEmailCommand } from "@/state/auth-flow-commands";
import { providerSignInCommand, recoverDeletionCommand, resolveCloudMarkerCommand } from "@/state/cloud-commands";
import { fireAtomCommand } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

import { ProviderSignInButtons } from "./provider-sign-in-buttons";
import { PasswordField, TextField } from "./sign-in-fields";

interface RecoveryProps {
    retry: () => void;
    stage: RecoveryStage;
}

function Screen({
    title,
    body,
    children,
    footer,
}: {
    title: string;
    body: string;
    children?: ReactNode;
    footer?: ReactNode;
}) {
    const insets = useSafeAreaInsets();
    return (
        <View className="bg-background flex-1" style={{ paddingTop: insets.top, paddingBottom: insets.bottom }}>
            <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} className="flex-1">
                <ScrollView contentContainerClassName="grow" keyboardShouldPersistTaps="handled">
                    <View className="w-full max-w-lg flex-1 self-center px-6 pt-14 pb-3">
                        <Text
                            accessibilityRole="header"
                            className="font-sans-bold text-foreground text-[30px] leading-9 tracking-[-0.8px]"
                        >
                            {title}
                        </Text>
                        <Text accessibilityLiveRegion="polite" className="text-muted text-body mt-2.5 mb-[30px]">
                            {body}
                        </Text>
                        {children ? <View className="border-border border-b">{children}</View> : null}
                        {footer ? <View className="mt-auto gap-1.5 pt-6">{footer}</View> : null}
                    </View>
                </ScrollView>
            </KeyboardAvoidingView>
        </View>
    );
}

function Action({
    label,
    onPress,
    disabled,
    danger,
}: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    danger?: boolean;
}) {
    return (
        <Button
            className={
                danger
                    ? "bg-danger border-danger min-h-13 rounded-full"
                    : "bg-accent border-accent min-h-13 rounded-full"
            }
            disabled={disabled}
            fullWidth
            // tailwind-merge treats a `text-*` size token as a color, so a size here would drop the color.
            labelClassName={danger ? "font-sans-semibold text-background" : "font-sans-semibold text-accent-foreground"}
            onPress={onPress}
            size="lg"
        >
            {label}
        </Button>
    );
}

function Link({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
    return (
        <Pressable
            accessibilityRole="button"
            className="min-h-11 items-center justify-center active:opacity-70 disabled:opacity-40"
            disabled={disabled}
            onPress={onPress}
        >
            <Text className="text-foreground font-sans-semibold text-callout text-center">{label}</Text>
        </Pressable>
    );
}

function Failure({ message }: { message: string }) {
    const colors = useColors();
    return (
        <View accessibilityRole="alert" className="flex-row items-start gap-2">
            <HugeiconsIcon color={colors.danger} icon={AlertCircleIcon} size={19} />
            <Text className="text-danger text-subtitle flex-1">{message}</Text>
        </View>
    );
}

function Step({
    children,
    label,
    number,
    status,
}: {
    children?: ReactNode;
    label: string;
    number: number;
    status: "complete" | "current" | "failed" | "waiting";
}) {
    const colors = useColors();
    const waiting = status === "waiting";
    const complete = status === "complete";
    const badge = {
        current: "bg-accent",
        failed: "bg-danger",
        waiting: "border-muted border",
    };
    const ink = {
        current: "text-accent-foreground",
        failed: "text-background",
        waiting: "text-muted",
    };
    return (
        <View className="border-border border-t">
            <View accessible className="min-h-[54px] flex-row items-center gap-3 py-2">
                {complete ? (
                    <HugeiconsIcon color={colors.income} icon={CheckmarkCircle02Icon} size={22} strokeWidth={1.5} />
                ) : (
                    <View className={`size-[22px] items-center justify-center rounded-full ${badge[status]}`}>
                        <Text className={`font-mono-medium text-footnote ${ink[status]}`}>{number}</Text>
                    </View>
                )}
                <Text
                    className={`text-callout flex-1 ${waiting || complete ? "font-sans-medium text-muted" : "font-sans-semibold text-foreground"}`}
                >
                    {label}
                </Text>
            </View>
            {children ? <View className="pb-5">{children}</View> : null}
        </View>
    );
}

function Detail({ account, body }: { account?: boolean; body: string }) {
    const colors = useColors();
    const t = useTranslation();
    return (
        <View className="border-border flex-row gap-3.5 border-t py-[17px]">
            <HugeiconsIcon
                color={colors.foreground}
                icon={account ? UserCheck01Icon : SmartPhone01Icon}
                size={21}
                strokeWidth={1.5}
            />
            <View className="flex-1 gap-1">
                <Text className="text-body font-sans-bold text-foreground">
                    {t(account ? "recovery.account" : "recovery.device")}
                </Text>
                <Text className="text-body text-muted">{body}</Text>
            </View>
        </View>
    );
}

type ConfirmStage = Extract<RecoveryStage, { step: "confirm" }>;

function SignIn({
    client,
    retry,
    stage,
}: {
    client: NonNullable<typeof authClient>;
    retry: () => void;
    stage: ConfirmStage;
}) {
    const { language } = useLanguage();
    const t = useTranslation();
    const activation = useAuthSession();
    const registry = use(RegistryContext);
    const [emailForm, setEmailForm] = useState(stage.method === "password");
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const busy = stage.method !== undefined;
    const slow = useLongWait(busy);
    const confirm = (next: Omit<ConfirmStage, "step">) =>
        registry.set(deletionRecoveryAtom, { step: "confirm", ...next });
    const prepare = (userId: string) => {
        fireAtomCommand(
            registry,
            recoverDeletionCommand,
            userId,
            {
                onFailure: (cause) =>
                    confirm({
                        error: t(
                            Cause.squash(cause) instanceof RecoveryAccountMismatch
                                ? "recovery.wrongAccount"
                                : "recovery.checkFailed"
                        ),
                    }),
                onSuccess: (phase) => {
                    if (phase === "prepared") {
                        registry.set(deletionRecoveryAtom, { step: "active" });
                        return;
                    }
                    registry.set(deletionRecoveryAtom, { step: "cloud" });
                    retry();
                },
            },
            SILENT
        );
    };
    const start = (request: SignInRequest) => {
        if (busy || registry.get(deletionRecoveryAtom) !== stage) {
            return;
        }
        confirm({ method: request.provider });
        fireAtomCommand(
            registry,
            providerSignInCommand,
            { activation, client, request },
            {
                onFailure: (failure) => {
                    const error = Cause.squash(failure);
                    const cause = error instanceof ProviderSignInError ? error.cause : error;
                    if (isSignInCancellation(cause)) {
                        confirm({});
                        return;
                    }
                    confirm({
                        error: t("recovery.providerFailed", {
                            provider: request.provider === "apple" ? "Apple" : "Google",
                        }),
                    });
                },
                onSuccess: (id) => (id ? prepare(id) : confirm({})),
            },
            SILENT
        );
    };
    const submit = () => {
        if (busy || !email.trim() || !password || registry.get(deletionRecoveryAtom) !== stage) {
            return;
        }
        confirm({ method: "password" });
        const fetchOptions = { headers: { "accept-language": language } };
        fireAtomCommand(
            registry,
            signInEmailCommand,
            { client, email, fetchOptions, password },
            {
                onFailure: (failure) => {
                    const error = Cause.squash(failure);
                    confirm({ error: signInFailureMessage(error instanceof EmailAuthError ? error.cause : error, t) });
                },
                onSuccess: (result) =>
                    result === "verify" ? confirm({ error: t("recovery.verify") }) : prepare(result.userId),
            },
            SILENT
        );
    };
    const toggleEmail = () => {
        confirm({});
        setPassword("");
        setEmailForm(!emailForm);
    };

    if (!emailForm) {
        return (
            <View className="gap-2.5">
                {stage.error ? <Failure message={stage.error} /> : null}
                {slow ? <Text className="text-muted text-body">{t("auth.signIn.pending")}</Text> : null}
                <ProviderSignInButtons busy={null} disabled={busy} onEmail={toggleEmail} start={start} />
                <Link
                    disabled={busy}
                    label={t("recovery.cantSignIn")}
                    onPress={() => registry.set(deletionRecoveryAtom, { step: "fresh" })}
                />
            </View>
        );
    }
    return (
        <View className="gap-1.5">
            <View className="gap-3 pb-3.5">
                <TextField
                    accessibilityLabel={t("auth.email.email")}
                    autoComplete="email"
                    autoFocus
                    editable={!busy}
                    keyboardType="email-address"
                    label={t("auth.email.email")}
                    onChangeText={setEmail}
                    textContentType="emailAddress"
                    value={email}
                />
                <PasswordField
                    autoComplete="current-password"
                    editable={!busy}
                    labelled
                    label={t("auth.email.password")}
                    onChangeText={setPassword}
                    onSubmitEditing={submit}
                    returnKeyType="go"
                    textContentType="password"
                    value={password}
                />
                {stage.error ? <Failure message={stage.error} /> : null}
            </View>
            <Action
                disabled={busy || !email.trim() || !password}
                label={t(slow ? "auth.signIn.pending" : "auth.email.signIn.action")}
                onPress={submit}
            />
            <Link disabled={busy} label={t("recovery.back")} onPress={toggleEmail} />
        </View>
    );
}

function Decision({ stage, retry }: RecoveryProps) {
    const t = useTranslation();
    const registry = use(RegistryContext);
    const erase = stage.step === "fresh" || stage.step === "erase";
    const failed = "failed" in stage && stage.failed;
    const busy = !failed && (stage.step === "open" || stage.step === "erase");
    // Once the device marker is durable, signing in again could reopen a half-erased ledger.
    const canGoBack = stage.step === "fresh";
    const slow = useLongWait(busy);
    const resolve = () => {
        if (busy || registry.get(deletionRecoveryAtom) !== stage) {
            return;
        }
        const step = erase ? "erase" : "open";
        registry.set(deletionRecoveryAtom, { step });
        if (stage.step === "erase") {
            retry();
            return;
        }
        fireAtomCommand(
            registry,
            resolveCloudMarkerCommand,
            erase ? "erase" : "keep",
            {
                onFailure: (cause) => {
                    const error = Cause.squash(cause);
                    const writeFailed = erase && error instanceof SecureStorageError && error.operation === "write";
                    registry.set(deletionRecoveryAtom, { failed: true, step: writeFailed ? "fresh" : step });
                },
                onSuccess: retry,
            },
            SILENT
        );
    };
    const label = erase ? t(failed ? "recovery.retryErase" : "recovery.erase") : t("recovery.open");
    return (
        <Screen
            body={t(erase ? "recovery.localOnly" : "recovery.neverStarted")}
            footer={
                <>
                    {failed ? <Failure message={t(erase ? "recovery.eraseFailed" : "recovery.openFailed")} /> : null}
                    <Action
                        danger={erase}
                        disabled={busy}
                        label={slow ? t(erase ? "recovery.erasing" : "recovery.opening") : label}
                        onPress={resolve}
                    />
                    {erase ? (
                        <Link
                            disabled={!canGoBack}
                            label={t("recovery.back")}
                            onPress={() => registry.set(deletionRecoveryAtom, { step: "confirm" })}
                        />
                    ) : null}
                </>
            }
            title={t(erase ? "recovery.startFresh" : "recovery.active")}
        >
            {erase ? (
                <>
                    <Detail body={t("recovery.permanent")} />
                    <Detail account body={t("recovery.untouched")} />
                </>
            ) : (
                <>
                    <Detail account body={t("recovery.requestAgain")} />
                    <Detail body={t("recovery.kept")} />
                </>
            )}
        </Screen>
    );
}

export function DeletionRecovery({ stage, retry }: RecoveryProps) {
    const offline = useCloudSocketDown();
    const t = useTranslation();
    const registry = use(RegistryContext);
    if (stage.step === "active" || stage.step === "fresh" || stage.step === "open" || stage.step === "erase") {
        return <Decision retry={retry} stage={stage} />;
    }
    const fresh = (
        <Link label={t("recovery.freshHere")} onPress={() => registry.set(deletionRecoveryAtom, { step: "fresh" })} />
    );
    if (stage.step === "confirm" && !authClient) {
        return (
            <Screen
                body={t("recovery.openFailed")}
                footer={
                    <>
                        <Action label={t("recovery.open")} onPress={retry} />
                        {fresh}
                    </>
                }
                title={t("settings.account.delete")}
            />
        );
    }
    const confirm = stage.step === "confirm";
    const device = stage.step === "device";
    const paused = stage.step === "cloud" && stage.failed;
    const incomplete = device && stage.failed;
    const resume = () => {
        registry.set(deletionRecoveryAtom, { step: device ? "device" : "cloud" });
        retry();
    };
    const deletion = {
        confirm: { label: t("recovery.delete"), status: "waiting" },
        cloud: { label: t(paused ? "recovery.paused" : "recovery.deleting"), status: paused ? "failed" : "current" },
        device: { label: t("recovery.deleted"), status: "complete" },
    } as const;
    const cleanup = device
        ? ({
              label: t(incomplete ? "recovery.cleanupFailed" : "recovery.erasing"),
              status: incomplete ? "failed" : "current",
          } as const)
        : ({ label: t("recovery.eraseHere"), status: "waiting" } as const);
    const pausedBody = t(offline ? "recovery.offline" : "recovery.pausedBody");
    const body = {
        confirm: t("recovery.signIn"),
        cloud: paused ? pausedBody : t("recovery.keepOpen"),
        device: t(incomplete ? "recovery.incompleteBody" : "recovery.deletedBody"),
    };
    return (
        <Screen
            body={body[stage.step]}
            footer={paused ? fresh : null}
            title={t(incomplete ? "recovery.incomplete" : "settings.account.delete")}
        >
            <Step
                label={t(confirm ? "recovery.confirm" : "recovery.confirmed")}
                number={1}
                status={confirm ? "current" : "complete"}
            >
                {confirm && authClient ? <SignIn client={authClient} retry={retry} stage={stage} /> : null}
            </Step>
            <Step {...deletion[stage.step]} number={2}>
                {paused ? <Action label={t("common.retry")} onPress={resume} /> : null}
            </Step>
            <Step {...cleanup} number={3}>
                {incomplete ? <Action label={t("recovery.retryCleanup")} onPress={resume} /> : null}
            </Step>
        </Screen>
    );
}
