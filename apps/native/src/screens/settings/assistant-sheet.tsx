import { router, Stack } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { Button } from "panelui-native/components/button";
import { useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Clipboard, Linking, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { ProviderSignInButtons } from "@/components/account/provider-sign-in-buttons";
import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { LinkRow } from "@/components/list/list-row";
import { OutlayrLogo } from "@/components/settings/connection-logo";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { SettingsCard } from "@/components/settings/settings-card";
import { StepList } from "@/components/settings/step-list";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { assistantById, MCP_SERVER_URL, OTHER_ASSISTANTS } from "@/domain/assistants";
import type { Assistant, AssistantSurface, ConnectedApp } from "@/domain/assistants";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useMcpConnections, useRevokeMcpConnection } from "@/hooks/use-mcp-connections";
import type { McpConnectionsResult, RevokeMcpConnection } from "@/hooks/use-mcp-connections";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { authClient } from "@/lib/auth-client";
import { useAuthSession } from "@/lib/auth-session";
import { useTimers } from "@/lib/lifecycle";
import { useProviderSignIn } from "@/lib/use-provider-sign-in";

import { AnyAssistantLogo, ConnectedAppLogo, ConnectedCard } from "./assistant-parts";

const COPIED_MS = 1500;
const ASSISTANT_LOGO = 40;
const OUTLAYR_LOGO = 44;
const SHEET_BOTTOM = 28;
/** Below this, in split screen, the button would leave no room to scroll. */
const PINNED_MIN_HEIGHT = 560;
const LINK_CLASS = Platform.OS === "android" ? "text-m3-primary" : "text-tint";

type AuthClient = NonNullable<typeof authClient>;

function surfaceLabel(t: TranslateFn, surface: AssistantSurface): string {
    return surface.kind === "cli" && surface.labelKey !== undefined ? t(surface.labelKey) : surface.label;
}

function belongsTo(app: ConnectedApp, id: string): boolean {
    if (id === OTHER_ASSISTANTS) {
        return app.assistant === null || app.assistant.id === OTHER_ASSISTANTS;
    }
    return app.assistant?.id === id;
}

export function AssistantSheet({ id, openSurface }: { id: string; openSurface?: string }) {
    const { accountId, profile } = useAuthSession();
    const result = useMcpConnections();
    const revoke = useRevokeMcpConnection();
    const assistant = assistantById(id);
    return assistant === undefined ? null : (
        <AssistantSheetView
            assistant={assistant}
            email={profile?.email}
            openSurface={openSurface}
            result={result}
            revoke={revoke}
            signedIn={accountId !== null}
        />
    );
}

export interface AssistantSheetViewProps {
    assistant: Assistant;
    email?: string;
    /** The label of the surface to show the steps of, though the assistant may be connected already. */
    openSurface?: string;
    result: McpConnectionsResult;
    revoke: RevokeMcpConnection;
    signedIn: boolean;
}

export function AssistantSheetView({
    assistant,
    email,
    openSurface,
    result,
    revoke,
    signedIn,
}: AssistantSheetViewProps) {
    const t = useTranslation();
    const { height } = useWindowDimensions();
    const insets = useSafeAreaInsets();
    const [surfaceIndex, setSurfaceIndex] = useState(() =>
        Math.max(
            assistant.surfaces.findIndex(({ label }) => label === openSurface),
            0
        )
    );
    const [stepsOpen, setStepsOpen] = useState(openSurface !== undefined);
    const surface = assistant.surfaces[surfaceIndex];
    if (surface === undefined) {
        return null;
    }

    const apps = result.kind === "ready" ? result.apps.filter((app) => belongsTo(app, assistant.id)) : [];
    const connected = apps.length > 0;
    // Until the list answers, a connected assistant would flash its setup steps.
    const pending = signedIn && result.kind === "loading";
    const showSteps = !pending && (!connected || stepsOpen);
    const title = assistant.nameKey === undefined ? assistant.name : t(assistant.nameKey);

    return (
        <View style={{ maxHeight: height - insets.top - SHEET_CARD_GAP }}>
            <SheetHeader title={title} />
            <Stack.Screen.Title>{title}</Stack.Screen.Title>
            <CloseToolbar placement="left" />
            <SheetBody footer={showSteps ? <SurfaceAction signedIn={signedIn} surface={surface} /> : null}>
                <Pair assistant={assistant} surface={surface} />
                <AccountSection email={email} signedIn={signedIn} />
                <InlineFailure message={result.kind === "error" ? t("settings.assistants.loadFailed") : null} />
                {connected ? (
                    <ConnectedCard
                        items={apps.flatMap(({ connections, label }) =>
                            connections.map((connection) => ({
                                connection,
                                label,
                                othersStay: connections.length > 1,
                            }))
                        )}
                        revoke={revoke}
                    />
                ) : null}
                {connected ? (
                    <SettingsCard>
                        <LinkRow onPress={() => setStepsOpen(!stepsOpen)} title={t("settings.assistants.setupSteps")} />
                    </SettingsCard>
                ) : null}
                {showSteps ? (
                    <>
                        {assistant.surfaces.length > 1 ? (
                            <View className="pb-2.5">
                                <SegmentedControl
                                    onChange={setSurfaceIndex}
                                    options={assistant.surfaces.map((candidate, index) => ({
                                        label: surfaceLabel(t, candidate),
                                        value: index,
                                    }))}
                                    value={surfaceIndex}
                                />
                            </View>
                        ) : null}
                        <View className={cn(!signedIn && "opacity-50")}>
                            {surface.kind === "chat" ? (
                                <ChatSteps signedIn={signedIn} surface={surface} />
                            ) : (
                                <CliSteps signedIn={signedIn} surface={surface} />
                            )}
                        </View>
                    </>
                ) : null}
                <Text className="text-footnote text-muted px-1.5 pb-1 text-center">
                    {t("settings.assistants.footer")}
                </Text>
            </SheetBody>
        </View>
    );
}

/** `fitToContents` measures it, so nothing here fills the height. */
function SheetBody({ children, footer }: { children: ReactNode; footer: ReactNode }) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const sheetBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const largeText = useAccessibilityTextSize();
    const pinned = !largeText && height >= PINNED_MIN_HEIGHT;
    return (
        <>
            <ScrollView
                contentContainerStyle={{
                    paddingBottom: pinned ? 0 : sheetBottom,
                    paddingHorizontal: 16,
                    paddingTop: Platform.OS === "android" ? 0 : headerHeight,
                }}
                contentInsetAdjustmentBehavior="never"
                showsVerticalScrollIndicator={false}
                style={{ flexGrow: 0 }}
            >
                {children}
                {pinned ? null : <View className="pt-2">{footer}</View>}
            </ScrollView>
            {pinned ? (
                <View className="px-4 pt-2" style={{ paddingBottom: sheetBottom }}>
                    {footer}
                </View>
            ) : null}
        </>
    );
}

/** The assistant, some dots, and Outlayr. The title already says it. */
function Pair({ assistant, surface }: { assistant: Assistant; surface: AssistantSurface }) {
    const anyApp = surface.kind === "cli" && surface.labelKey !== undefined;
    return (
        <View
            accessibilityElementsHidden
            className="flex-row items-center justify-center gap-2.5 pt-1.5 pb-3"
            importantForAccessibility="no-hide-descendants"
        >
            {anyApp ? (
                <AnyAssistantLogo size={ASSISTANT_LOGO} />
            ) : (
                <ConnectedAppLogo assistant={assistant} size={ASSISTANT_LOGO} />
            )}
            {["a", "b", "c"].map((dot) => (
                <View className="bg-subtle size-[5px] rounded-full opacity-40" key={dot} />
            ))}
            <OutlayrLogo size={OUTLAYR_LOGO} />
        </View>
    );
}

function AccountSection({ email, signedIn }: { email?: string; signedIn: boolean }) {
    const t = useTranslation();
    if (signedIn) {
        return (
            <SettingsCard>
                <LinkRow
                    detail={email}
                    title={t("settings.assistants.account")}
                    value={t("settings.assistants.signedIn")}
                />
            </SettingsCard>
        );
    }
    return authClient === null ? null : <SignedOutSignIn client={authClient} />;
}

function SignedOutSignIn({ client }: { client: AuthClient }) {
    const t = useTranslation();
    const { busy, error, start } = useProviderSignIn(client);
    return (
        <View className="gap-3 pb-4">
            <Text className="text-muted text-subtitle px-1 leading-snug">{t("settings.assistants.signInBody")}</Text>
            {/* Pushed over this sheet, iOS shows the email step as a card with no way back but a swipe. */}
            <ProviderSignInButtons
                busy={busy}
                emailRoute="/settings/email"
                onEmail={() => router.back()}
                start={start}
            />
            <InlineFailure message={error} />
        </View>
    );
}

function ChatSteps({ signedIn, surface }: { signedIn: boolean; surface: Extract<AssistantSurface, { kind: "chat" }> }) {
    const t = useTranslation();
    return (
        <SettingsCard>
            <StepList
                steps={surface.steps.map((step) =>
                    step.url
                        ? { below: <CopyLine disabled={!signedIn} link value={MCP_SERVER_URL} />, text: t(step.text) }
                        : t(step.text)
                )}
            />
        </SettingsCard>
    );
}

function CliSteps({ signedIn, surface }: { signedIn: boolean; surface: Extract<AssistantSurface, { kind: "cli" }> }) {
    const t = useTranslation();
    const { command } = surface;
    return (
        <>
            <SettingsCard>
                <StepList
                    steps={[
                        t("settings.assistants.promptStep"),
                        surface.labelKey === undefined
                            ? t("settings.assistants.pastePrompt", { name: surface.label })
                            : t("settings.assistants.pasteAnywhere"),
                        t(surface.signIn),
                    ]}
                />
            </SettingsCard>
            <SettingsCard>
                <Text className="text-foreground text-footnote py-2.5 font-mono" selectable>
                    {t("settings.assistants.prompt", { url: MCP_SERVER_URL })}
                </Text>
            </SettingsCard>
            {command === undefined ? null : (
                <SettingsCard title={t("settings.assistants.orCommand")}>
                    <CopyLine disabled={!signedIn} value={command} />
                </SettingsCard>
            )}
        </>
    );
}

/** What the steps need first: the assistant's own settings, or the words to paste into it. */
function SurfaceAction({ signedIn, surface }: { signedIn: boolean; surface: AssistantSurface }) {
    const t = useTranslation();
    const [copied, copy] = useCopy();
    if (surface.kind === "cli") {
        return (
            <Button
                className="rounded-full"
                disabled={!signedIn}
                fullWidth
                onPress={() => copy(t("settings.assistants.prompt", { url: MCP_SERVER_URL }))}
                size="lg"
                variant="primary"
            >
                {t(copied ? "common.copied" : "settings.assistants.copyPrompt")}
            </Button>
        );
    }
    const { openUrl } = surface;
    return openUrl === undefined ? null : (
        <Button
            className="rounded-full"
            disabled={!signedIn}
            fullWidth
            onPress={() => {
                Linking.openURL(openUrl).catch(() => undefined);
            }}
            size="lg"
            variant="primary"
        >
            {t("settings.assistants.open", { name: surface.label })}
        </Button>
    );
}

// A second tap restarts the moment instead of letting the first timer clear it early.
function useCopy() {
    const timers = useTimers();
    const [copied, setCopied] = useState(false);
    const reset = useRef<(() => void) | null>(null);
    const copy = (value: string) => {
        Clipboard.setString(value);
        reset.current?.();
        setCopied(true);
        reset.current = timers.after(COPIED_MS, () => setCopied(false));
    };
    return [copied, copy] as const;
}

function CopyLine({ disabled, link = false, value }: { disabled: boolean; link?: boolean; value: string }) {
    const t = useTranslation();
    const largeText = useAccessibilityTextSize();
    const [copied, copy] = useCopy();
    return (
        // A linked address rises into the slack of the 44 pt Copy target, to sit right under its step.
        <View
            className={cn(
                "gap-x-3",
                largeText ? "py-1" : "flex-row items-center",
                link && !largeText && "-mt-2 mb-1.5"
            )}
        >
            <Text
                className={cn(
                    "text-footnote",
                    !largeText && "shrink",
                    link ? LINK_CLASS : "text-foreground flex-1 py-2.5 font-mono"
                )}
                selectable
            >
                {value}
            </Text>
            <Pressable
                accessibilityRole="button"
                className="min-h-11 justify-center self-start active:opacity-60"
                disabled={disabled}
                onPress={() => copy(value)}
            >
                <Text className={cn("text-footnote font-sans-semibold", LINK_CLASS)}>
                    {t(copied ? "common.copied" : "common.copy")}
                </Text>
            </Pressable>
        </View>
    );
}
