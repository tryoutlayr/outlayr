import { Button } from "panelui-native/components/button";
import type { InputProps } from "panelui-native/components/input";
import { OtpInput } from "panelui-native/components/otp-input";
import type { ReactNode } from "react";
import { KeyboardAvoidingView, Pressable, ScrollView, View } from "react-native";

import type { EmailSignInRoute } from "@/components/account/provider-sign-in-buttons";
import { PasswordField, TextField } from "@/components/account/sign-in-fields";
import { BusyText } from "@/components/busy-text";
import { Text } from "@/components/text";
import { useLongWait } from "@/hooks/use-long-wait";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useWideScreen } from "@/navigation/screen-frame";
import { useColors } from "@/theme/use-colors";

import {
    CODE_LENGTH,
    useCreateStep,
    useEmailFlow,
    useEmailStep,
    useNewPasswordStep,
    useResetCodeStep,
    useSignInStep,
    useVerifyStep,
} from "./email-steps";
import type { CodeStep, Flow } from "./email-steps";

export function EmailSignIn({ route }: { route: Exclude<EmailSignInRoute, "/settings/email"> }) {
    const current = useEmailFlow(route);
    if (current === null) {
        return null;
    }
    const { flow, otp, step } = current;
    const steps: Record<typeof step, ReactNode> = {
        create: <CreateStep {...flow} />,
        email: <EmailStep {...flow} />,
        "new-password": <NewPasswordStep flow={flow} otp={otp} />,
        reset: <ResetCodeStep {...flow} />,
        "sign-in": <SignInStep {...flow} />,
        verify: <VerifyStep {...flow} />,
    };
    return (
        <KeyboardAvoidingView behavior="padding" className="bg-fr-ground flex-1">
            {steps[step]}
        </KeyboardAvoidingView>
    );
}

function EmailStep(flow: Flow) {
    const t = useTranslation();
    const { email, error, ready, setEmail, submit } = useEmailStep(flow);

    return (
        <StepLayout title={t("auth.email.start.title")}>
            <TextField
                accessibilityLabel={t("auth.email.email")}
                autoComplete="email"
                autoFocus
                errorMessage={error ?? undefined}
                keyboardType="email-address"
                onChangeText={setEmail}
                onSubmitEditing={submit}
                returnKeyType="next"
                textContentType="emailAddress"
                value={email}
            />
            <Action disabled={!ready} label={t("common.continue")} onPress={submit} />
        </StepLayout>
    );
}

function SignInStep(flow: Flow) {
    const t = useTranslation();
    const colors = useColors();
    const { busy, changeEmail, create, error, forgot, password, setPassword, submit } = useSignInStep(flow);
    const sending = useLongWait(busy === "forgot");

    return (
        <StepLayout lead={<Who email={flow.email} onChange={changeEmail} />} title={t("auth.email.password.title")}>
            <PasswordField
                autoComplete="current-password"
                autoFocus
                errorMessage={error ?? undefined}
                label={t("auth.email.password")}
                onChangeText={setPassword}
                onSubmitEditing={submit}
                returnKeyType="go"
                textContentType="password"
                value={password}
            />
            {sending ? (
                <BusyText className="text-subtitle" color={colors.muted}>
                    {t("auth.email.sending")}
                </BusyText>
            ) : (
                <Link disabled={busy !== null} label={t("auth.email.forgot")} onPress={forgot} />
            )}
            <Action
                busy={busy === "sign-in"}
                busyLabel="auth.signIn.pending"
                disabled={!password || busy === "forgot"}
                label={t("auth.email.signIn.action")}
                onPress={submit}
            />
            <Pressable accessibilityRole="button" className="items-center" onPress={create}>
                <Text className="font-sans-medium text-fr-muted text-subtitle">{t("auth.email.create")}</Text>
            </Pressable>
        </StepLayout>
    );
}

function CreateStep(flow: Flow) {
    const t = useTranslation();
    const { busy, error, password, ready, setPassword, submit } = useCreateStep(flow);

    return (
        <StepLayout lead={<Who email={flow.email} />} title={t("auth.email.create.title")}>
            <NewPasswordField
                errorMessage={error ?? undefined}
                onChangeText={setPassword}
                onSubmitEditing={ready ? submit : undefined}
                value={password}
            />
            <Action
                busy={busy === "create"}
                busyLabel="auth.email.sending"
                disabled={!ready}
                label={t("auth.email.create.action")}
                onPress={submit}
            />
        </StepLayout>
    );
}

function VerifyStep(flow: Flow) {
    return <CodeEntryStep email={flow.email} {...useVerifyStep(flow)} />;
}

function ResetCodeStep(flow: Flow) {
    return <CodeEntryStep email={flow.email} {...useResetCodeStep(flow)} />;
}

function CodeEntryStep({ email, ...entry }: CodeStep & { email: string }) {
    const t = useTranslation();
    return (
        <StepLayout body={t("auth.email.verify.body", { email })} title={t("auth.email.verify.title")}>
            <CodeEntry {...entry} />
        </StepLayout>
    );
}

function NewPasswordStep({ flow, otp }: { flow: Flow; otp: string }) {
    const t = useTranslation();
    const { busy, codeFailed, error, password, ready, resend, setPassword, submit } = useNewPasswordStep(flow, otp);

    return (
        <StepLayout lead={<Who email={flow.email} />} title={t("auth.email.newPassword.title")}>
            <NewPasswordField
                errorMessage={error ?? undefined}
                label={t("auth.email.newPassword")}
                onChangeText={setPassword}
                onSubmitEditing={ready ? submit : undefined}
                value={password}
            />
            {codeFailed ? <Link disabled={busy !== null} label={t("auth.email.resend")} onPress={resend} /> : null}
            <Action
                busy={busy === "reset"}
                busyLabel="auth.signIn.pending"
                disabled={!ready || busy === "resend"}
                label={t("auth.email.reset.action")}
                onPress={submit}
            />
        </StepLayout>
    );
}

function StepLayout({
    title,
    body,
    lead,
    children,
}: {
    title: string;
    body?: string;
    lead?: ReactNode;
    children: ReactNode;
}) {
    const wide = useWideScreen();
    return (
        <ScrollView
            className="flex-1"
            contentContainerClassName="pt-safe-offset-14 android:pt-safe-offset-19 pb-safe-offset-5 px-6"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
        >
            <View className={wide ? "w-full max-w-[400px] self-center" : "w-full"}>
                <Text className="font-sans-semibold text-fr-ink text-[28px] leading-[33px] tracking-[-0.5px]">
                    {title}
                </Text>
                {body ? <Text className="text-fr-muted text-subtitle pt-2 leading-snug">{body}</Text> : null}
                {lead}
                <View className="gap-4 pt-6">{children}</View>
            </View>
        </ScrollView>
    );
}

function Who({ email, onChange }: { email: string; onChange?: () => void }) {
    const t = useTranslation();
    return (
        <View className="flex-row items-center gap-2 pt-2">
            <Text className="text-fr-muted text-subtitle shrink" numberOfLines={1}>
                {email}
            </Text>
            {onChange ? (
                <Pressable accessibilityRole="button" hitSlop={12} onPress={onChange}>
                    <Text className="font-sans-semibold text-fr-ink text-subtitle">{t("auth.email.change")}</Text>
                </Pressable>
            ) : null}
        </View>
    );
}

function Link({ label, onPress, disabled }: { label: string; onPress: () => void; disabled?: boolean }) {
    return (
        <Pressable
            accessibilityRole="button"
            className="self-start disabled:opacity-50"
            disabled={disabled}
            hitSlop={12}
            onPress={onPress}
        >
            <Text className="font-sans-semibold text-fr-ink text-subtitle">{label}</Text>
        </Pressable>
    );
}

function Action({
    label,
    onPress,
    disabled = false,
    busy = false,
    busyLabel,
}: {
    label: string;
    onPress: () => void;
    disabled?: boolean;
    busy?: boolean;
    busyLabel?: TranslationKey;
}) {
    const t = useTranslation();
    const colors = useColors();
    const slow = useLongWait(busy);
    return (
        <Button
            className="bg-fr-ink border-fr-ink min-h-13 rounded-full"
            disabled={disabled || busy}
            fullWidth
            labelClassName="font-sans-semibold text-body text-fr-ground"
            onPress={onPress}
            size="lg"
        >
            {slow && busyLabel ? (
                <BusyText className="font-sans-semibold text-body" color={colors.background}>
                    {t(busyLabel)}
                </BusyText>
            ) : (
                label
            )}
        </Button>
    );
}

function NewPasswordField({ label, ...input }: InputProps & { label?: string }) {
    const t = useTranslation();
    return (
        <PasswordField
            autoComplete="new-password"
            autoFocus
            description={t("auth.email.passwordHint")}
            label={label ?? t("auth.email.password")}
            returnKeyType="go"
            textContentType="newPassword"
            {...input}
        />
    );
}

function CodeEntry({ busy, code, complete, error, resend, resent, setCode }: CodeStep) {
    const t = useTranslation();
    const colors = useColors();
    const checking = useLongWait(busy === "code");
    return (
        <>
            <OtpInput
                accessibilityLabel={t("auth.email.code")}
                autoComplete="one-time-code"
                autoFocus
                cellClassName="bg-fr-card h-16 w-[46px] rounded-[14px]"
                errorMessage={error ?? undefined}
                length={CODE_LENGTH}
                onChangeText={(next) => busy !== "code" && setCode(next)}
                onComplete={complete}
                selectionColor="transparent"
                style={{ color: "transparent", opacity: 1 }}
                value={code}
            />
            {checking ? (
                <BusyText className="text-subtitle" color={colors.muted}>
                    {t("auth.email.checking")}
                </BusyText>
            ) : (
                <Link disabled={busy !== null} label={t("auth.email.resend")} onPress={resend} />
            )}
            {resent ? <Text className="text-fr-muted text-footnote">{t("auth.email.resent")}</Text> : null}
        </>
    );
}
