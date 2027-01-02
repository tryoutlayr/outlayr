import ViewIcon from "@hugeicons-pro/core-solid-rounded/ViewIcon";
import ViewOffSlashIcon from "@hugeicons-pro/core-solid-rounded/ViewOffSlashIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { router, useFocusEffect, useNavigation } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { use, useRef, useState } from "react";
import type { ComponentProps, ReactNode } from "react";
import { KeyboardAvoidingView, Platform, Pressable, View } from "react-native";
import type { TextInputInstance } from "react-native";

import { BusyText } from "@/components/busy-text";
import { InlineFailure } from "@/components/form/inline-failure";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text, TextInput } from "@/components/text";
import { cn } from "@/components/tw";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLongWait } from "@/hooks/use-long-wait";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useLedgerAdoption } from "@/lib/ledger-adoption";
import {
    CODE_LENGTH,
    useCreateStep,
    useEmailFlow,
    useEmailStep,
    useNewPasswordStep,
    useResetCodeStep,
    useSignInStep,
    useVerifyStep,
} from "@/screens/auth/email-steps";
import type { CodeStep, Flow } from "@/screens/auth/email-steps";
import { useColors } from "@/theme/use-colors";

import { AccountOri } from "./account-ori";

const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";
const NOT_A_DIGIT = /\D/g;

/** The email sign-in as pages of Tu cuenta. `EmailSignIn` draws the same steps for the first run. */
export function SettingsEmail() {
    const current = useEmailFlow("/settings/email");
    const { accountId } = useAuthSession();
    const { status } = useLedgerAdoption();
    const signedIn = accountId !== null && status === "settled";
    const navigation = useNavigation();
    // Adopting the ledger closes these pages. An account with nothing to adopt, as when signing in again, keeps them.
    useFocusEffect(() => {
        if (signedIn) {
            const routes = navigation.getState()?.routes ?? [];
            const pages = routes.length - 1 - routes.findLastIndex(({ name }) => name !== "settings/email");
            if (pages > 0) {
                router.dismiss(pages);
            }
        }
    });
    // Android's page starts below the app bar, which the keyboard's height does not count.
    const headerHeight = use(HeaderHeightContext) ?? 0;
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
        <KeyboardAvoidingView
            behavior="padding"
            className="flex-1"
            keyboardVerticalOffset={Platform.OS === "android" ? headerHeight : 0}
        >
            {steps[step]}
        </KeyboardAvoidingView>
    );
}

function StepPage({ children, email, title }: { children: ReactNode; email?: string; title: string }) {
    const t = useTranslation();
    return (
        <AreaPage
            area="account"
            header={<AreaPicture art={<AccountOri size="small" />} caption={email} size="small" title={title} />}
            keyboardShouldPersistTaps="handled"
            title={t("settings.account.signIn")}
        >
            {children}
        </AreaPage>
    );
}

type FieldProps = Omit<ComponentProps<typeof TextInput>, "className" | "ref"> & {
    accessory?: ReactNode;
    label: string;
};

/** A label with what is typed at the far end, or under it at the largest text sizes. */
function Field({ accessory, label, ...input }: FieldProps) {
    const colors = useColors();
    const stacked = useAccessibilityTextSize();
    const field = useRef<TextInputInstance>(null);
    return (
        <SettingsCard>
            <Pressable
                accessible={false}
                // TalkBack stops at anything Android can focus, and the field inside is already a stop.
                focusable={false}
                className={cn("min-h-13 gap-x-3", stacked ? "py-2" : "flex-row items-center")}
                onPress={() => field.current?.focus()}
            >
                <Text aria-hidden className="text-subtitle font-sans-semibold text-foreground">
                    {label}
                </Text>
                <View className={cn("flex-row items-center gap-3", !stacked && "flex-1")}>
                    <TextInput
                        accessibilityLabel={label}
                        autoCapitalize="none"
                        autoCorrect={false}
                        autoFocus
                        // Subtitle's size without its line height, which drops the text below the label on iOS.
                        className={cn(
                            "font-sans-semibold text-foreground min-h-11 flex-1 px-0 text-[15px]",
                            !stacked && "text-right"
                        )}
                        ref={field}
                        selectionColor={colors.tint}
                        {...input}
                    />
                    {accessory}
                </View>
            </Pressable>
        </SettingsCard>
    );
}

function PasswordField(input: Omit<FieldProps, "accessory" | "secureTextEntry">) {
    const t = useTranslation();
    const colors = useColors();
    const [revealed, setRevealed] = useState(false);
    return (
        <Field
            accessory={
                <Pressable
                    accessibilityLabel={t(revealed ? "auth.email.hidePassword" : "auth.email.showPassword")}
                    accessibilityRole="button"
                    hitSlop={12}
                    onPress={() => setRevealed(!revealed)}
                >
                    <HugeiconsIcon color={colors.foreground} icon={revealed ? ViewOffSlashIcon : ViewIcon} size={20} />
                </Pressable>
            }
            returnKeyType="go"
            secureTextEntry={!revealed}
            {...input}
        />
    );
}

function NewPasswordField(input: Omit<FieldProps, "accessory" | "secureTextEntry">) {
    const t = useTranslation();
    return (
        <>
            <PasswordField autoComplete="new-password" textContentType="newPassword" {...input} />
            <Text className="text-caption text-foreground px-1 pb-4">{t("auth.email.passwordHint")}</Text>
        </>
    );
}

function Link({ disabled, label, onPress }: { disabled?: boolean; label: string; onPress: () => void }) {
    return (
        <Pressable
            accessibilityRole="button"
            className="min-h-11 justify-center self-start px-1 active:opacity-60 disabled:opacity-50"
            disabled={disabled}
            onPress={onPress}
        >
            <Text className={cn("text-caption font-sans-bold", LINK_CLASS)}>{label}</Text>
        </Pressable>
    );
}

/** A request that can take a while says so where its link was. */
function Waiting({ children }: { children: string }) {
    const colors = useColors();
    return (
        <View className="min-h-11 justify-center px-1">
            <BusyText className="text-caption" color={colors.muted}>
                {children}
            </BusyText>
        </View>
    );
}

function EmailStep(flow: Flow) {
    const t = useTranslation();
    const { email, error, ready, setEmail, submit } = useEmailStep(flow);
    return (
        <StepPage title={t("auth.email.start.title")}>
            <Field
                autoComplete="email"
                keyboardType="email-address"
                label={t("auth.email.email")}
                onChangeText={setEmail}
                onSubmitEditing={submit}
                returnKeyType="next"
                textContentType="emailAddress"
                value={email}
            />
            <InlineFailure message={error} />
            <SettingsAction busy={false} busyLabel="" disabled={!ready} label={t("common.continue")} onPress={submit} />
        </StepPage>
    );
}

function SignInStep(flow: Flow) {
    const t = useTranslation();
    const { busy, changeEmail, create, error, forgot, password, setPassword, submit } = useSignInStep(flow);
    const sending = useLongWait(busy === "forgot");
    const signingIn = useLongWait(busy === "sign-in");
    return (
        <StepPage email={flow.email} title={t("auth.email.password.title")}>
            <PasswordField
                autoComplete="current-password"
                label={t("auth.email.password")}
                onChangeText={setPassword}
                onSubmitEditing={submit}
                textContentType="password"
                value={password}
            />
            <InlineFailure message={error} />
            <View className="flex-row flex-wrap justify-between gap-x-4 pb-3">
                <Link label={t("auth.email.change")} onPress={changeEmail} />
                {sending ? (
                    <Waiting>{t("auth.email.sending")}</Waiting>
                ) : (
                    <Link disabled={busy !== null} label={t("auth.email.forgot")} onPress={forgot} />
                )}
            </View>
            <SettingsAction
                busy={signingIn}
                busyLabel={t("auth.signIn.pending")}
                disabled={!password || busy !== null}
                label={t("auth.email.signIn.action")}
                onPress={submit}
            />
            <View className="pt-3">
                <Link label={t("auth.email.create")} onPress={create} />
            </View>
        </StepPage>
    );
}

function CreateStep(flow: Flow) {
    const t = useTranslation();
    const { busy, error, password, ready, setPassword, submit } = useCreateStep(flow);
    const sending = useLongWait(busy === "create");
    return (
        <StepPage email={flow.email} title={t("auth.email.create.title")}>
            <NewPasswordField
                label={t("auth.email.password")}
                onChangeText={setPassword}
                onSubmitEditing={ready ? submit : undefined}
                value={password}
            />
            <InlineFailure message={error} />
            <SettingsAction
                busy={sending}
                busyLabel={t("auth.email.sending")}
                disabled={!ready || busy !== null}
                label={t("auth.email.create.action")}
                onPress={submit}
            />
        </StepPage>
    );
}

function VerifyStep(flow: Flow) {
    return <CodePage email={flow.email} {...useVerifyStep(flow)} />;
}

function ResetCodeStep(flow: Flow) {
    return <CodePage email={flow.email} {...useResetCodeStep(flow)} />;
}

function CodePage({ busy, code, complete, email, error, resend, resent, setCode }: CodeStep & { email: string }) {
    const t = useTranslation();
    const checking = useLongWait(busy === "code");
    const change = (typed: string) => {
        if (busy === "code") {
            return;
        }
        const next = typed.replaceAll(NOT_A_DIGIT, "").slice(0, CODE_LENGTH);
        setCode(next);
        if (next.length === CODE_LENGTH && next !== code) {
            complete(next);
        }
    };
    return (
        <StepPage title={t("auth.email.verify.title")}>
            <Text className="text-caption text-foreground px-1 pt-1.5 pb-3">
                {t("auth.email.verify.body", { email })}
            </Text>
            <Field
                autoComplete="one-time-code"
                keyboardType="number-pad"
                label={t("auth.email.code")}
                onChangeText={change}
                style={{ fontVariant: ["tabular-nums"], letterSpacing: 4 }}
                textContentType="oneTimeCode"
                value={code}
            />
            <InlineFailure message={error} />
            {checking ? (
                <Waiting>{t("auth.email.checking")}</Waiting>
            ) : (
                <Link disabled={busy !== null} label={t("auth.email.resend")} onPress={resend} />
            )}
            {resent ? <Text className="text-footnote text-muted px-1">{t("auth.email.resent")}</Text> : null}
        </StepPage>
    );
}

function NewPasswordStep({ flow, otp }: { flow: Flow; otp: string }) {
    const t = useTranslation();
    const { busy, codeFailed, error, password, ready, resend, setPassword, submit } = useNewPasswordStep(flow, otp);
    const saving = useLongWait(busy === "reset");
    return (
        <StepPage email={flow.email} title={t("auth.email.newPassword.title")}>
            <NewPasswordField
                label={t("auth.email.newPassword")}
                onChangeText={setPassword}
                onSubmitEditing={ready ? submit : undefined}
                value={password}
            />
            <InlineFailure message={error} />
            {codeFailed ? <Link disabled={busy !== null} label={t("auth.email.resend")} onPress={resend} /> : null}
            <SettingsAction
                busy={saving}
                busyLabel={t("auth.signIn.pending")}
                disabled={!ready || busy !== null}
                label={t("auth.email.reset.action")}
                onPress={submit}
            />
        </StepPage>
    );
}
