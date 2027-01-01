import { Stack, useIsFocused, useLocalSearchParams, useRoute } from "expo-router";
import { HeaderHeightContext } from "expo-router/react-navigation";
import { useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Alert, Clipboard, Platform, ScrollView, TextInput, useWindowDimensions, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { SHEET_CARD_GAP } from "@/components/currency-picker-sheet";
import { InlineFailure } from "@/components/form/inline-failure";
import { SettingsAction } from "@/components/settings/settings-action";
import { SettingsCard } from "@/components/settings/settings-card";
import { SheetHeader } from "@/components/sheet-header";
import { ROUNDED, Text } from "@/components/text";
import { useSheetBottomPadding } from "@/components/use-sheet-insets";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useLongWait } from "@/hooks/use-long-wait";
import { useWebhookStatus } from "@/hooks/use-webhook-status";
import { useTranslation } from "@/i18n/context";
import { useLayoutMirror, useOnMount, useOnUnmount, useWhen } from "@/lib/lifecycle";
import { notifyFailure } from "@/lib/notify";
import { endpointAddress, newSigningSecret } from "@/lib/webhook-settings";
import type { WebhookEndpoint } from "@/lib/webhook-settings";
import { SHEET_HEADER_HEIGHT } from "@/navigation/material-chrome";
import { useAtomAction } from "@/state/use-atom-action";
import {
    addEndpointCommand,
    removeEndpointCommand,
    setEndpointSecretCommand,
    testEndpointCommand,
} from "@/state/webhook-commands";
import { useColors } from "@/theme/use-colors";

import { useCanManageWebhooks } from "./use-can-manage-webhooks";
import { WebhookAction } from "./webhook-action";
import { useCloseSheet, useSheetSession } from "./webhook-session";
import type { ShownSecret, WebhookSession } from "./webhook-session";

const ANDROID = Platform.OS === "android";
const SHEET_BOTTOM = 28;
/** About how many letters of an address the title shows on the narrowest phone. */
const TITLE_FITS = 24;

/** `fitToContents` measures the body, so nothing here takes `flex-1`. */
function WebhookSheet({ children, title }: { children: ReactNode; title: string }) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const paddingBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const { bottom, top } = useSafeAreaInsets();
    const keyboard = useKeyboardHeight();
    return (
        <View>
            <SheetHeader title={title} />
            {ANDROID ? null : <Stack.Screen.Title>{title}</Stack.Screen.Title>}
            <CloseToolbar placement="right" />
            <ScrollView
                automaticallyAdjustKeyboardInsets
                contentContainerStyle={{ paddingBottom, paddingHorizontal: 16, paddingTop: ANDROID ? 0 : headerHeight }}
                contentInsetAdjustmentBehavior="never"
                keyboardShouldPersistTaps="handled"
                showsVerticalScrollIndicator={false}
                // Android lifts the sheet over the keyboard without shrinking it; the bottom inset slides behind it.
                style={{
                    maxHeight: height - top - (ANDROID ? SHEET_HEADER_HEIGHT + bottom + keyboard : SHEET_CARD_GAP),
                }}
            >
                {children}
            </ScrollView>
        </View>
    );
}

/** Whether this sheet is still there to say how its own work went. */
function useOpen() {
    const open = useRef(true);
    useOnMount(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    });
    return open;
}

function SecretSheet({ onClose, secret }: { onClose: () => void; secret: ShownSecret }) {
    const t = useTranslation();
    const [copied, setCopied] = useState(false);
    useOnUnmount(onClose);

    return (
        <WebhookSheet
            title={t(secret.kind === "signing" ? "settings.webhooks.secret.signing" : "settings.webhooks.secret.token")}
        >
            <SettingsCard footer={t("settings.webhooks.secret.once")}>
                <Text className="text-foreground font-mono-medium text-caption px-1 py-3.5" selectable>
                    {secret.value}
                </Text>
            </SettingsCard>
            <View className="pt-2.5">
                <SettingsAction
                    busy={false}
                    busyLabel=""
                    disabled={false}
                    label={t(copied ? "common.copied" : "common.copy")}
                    onPress={() => {
                        Clipboard.setString(secret.value);
                        setCopied(true);
                    }}
                />
            </View>
        </WebhookSheet>
    );
}

export function WebhookSecretSheet() {
    const session = useSheetSession();
    const close = useCloseSheet();
    const { key } = useRoute();
    // Kept here, because closing the sheet clears the session's before the sheet has left the screen.
    const [secret, setSecret] = useState<ShownSecret | null>(null);
    // Before the first paint, so the sheet is measured with the secret in it.
    useLayoutMirror([session, key], ([owner, route]) => {
        const claimed = owner?.claim(route) ?? null;
        if (claimed !== null) {
            setSecret(claimed);
        } else if (owner !== null) {
            close();
        }
        return undefined;
    });
    return session === null || secret === null ? null : <SecretSheet onClose={() => session.end()} secret={secret} />;
}

export function AddWebhookSheet() {
    const session = useSheetSession();
    return session === null ? null : <AddForm session={session} />;
}

function AddForm({ session }: { session: WebhookSession }) {
    const t = useTranslation();
    const colors = useColors();
    const canManage = useCanManageWebhooks();
    const { key } = useRoute();
    const open = useOpen();
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const slow = useLongWait(busy);

    const refuse = (message: string) => {
        session.end();
        setError(message);
        if (!open.current) {
            notifyFailure({ title: message });
        }
    };

    const addEndpoint = useAtomAction(addEndpointCommand, {
        onFailure: () => refuse(t("settings.webhooks.add.failed")),
        onSettled: () => setBusy(false),
        onSuccess: ({ result, secret: value }) => {
            switch (result.kind) {
                case "added": {
                    session.show({ kind: "signing", value }, key);
                    break;
                }
                case "invalidUrl": {
                    refuse(t("settings.webhooks.add.invalidUrl"));
                    break;
                }
                case "invalidSecret": {
                    refuse(t("settings.webhooks.add.invalidSecret"));
                    break;
                }
                case "tooMany": {
                    refuse(t("settings.webhooks.add.tooMany"));
                    break;
                }
                default: {
                    refuse(t("settings.webhooks.add.failed"));
                    break;
                }
            }
        },
    });

    const submit = () => {
        if (!canManage || !session.begin()) {
            return;
        }
        setError(null);
        setBusy(true);
        addEndpoint({ secret: newSigningSecret(), url: url.trim() });
    };

    return (
        <WebhookSheet title={t("settings.webhooks.addAddress")}>
            <Stack.Screen options={{ gestureEnabled: !busy }} />
            <SettingsCard footer={t("settings.webhooks.add.disclosure")}>
                <TextInput
                    accessibilityLabel={t("settings.webhooks.add.field")}
                    autoCapitalize="none"
                    autoCorrect={false}
                    autoFocus
                    keyboardType="url"
                    onChangeText={(next) => {
                        setUrl(next);
                        setError(null);
                    }}
                    placeholder={t("settings.webhooks.add.placeholder")}
                    placeholderTextColor={colors.muted}
                    returnKeyType="done"
                    style={{
                        color: colors.foreground,
                        fontFamily: ROUNDED,
                        fontSize: 16,
                        minHeight: 50,
                        paddingHorizontal: 4,
                    }}
                    value={url}
                />
            </SettingsCard>
            <View className="gap-2 pt-2.5">
                <InlineFailure message={error} />
                <SettingsAction
                    busy={slow}
                    busyLabel={t("settings.webhooks.add.busy")}
                    disabled={busy || !canManage || url.trim() === ""}
                    label={t("settings.webhooks.add")}
                    onPress={submit}
                />
            </View>
        </WebhookSheet>
    );
}

export function WebhookAddressSheet() {
    const session = useSheetSession();
    return session === null ? null : <Address session={session} />;
}

function Address({ session }: { session: WebhookSession }) {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const t = useTranslation();
    const close = useCloseSheet();
    const focused = useIsFocused();
    const status = useWebhookStatus();
    const endpoints = status.kind === "ready" ? status.status.endpoints : null;
    const found = endpoints?.find((endpoint) => endpoint._id === id);
    // A removed address leaves the status before the sheet has closed.
    const [kept, setKept] = useState(found);
    if (found !== undefined && found !== kept) {
        setKept(found);
    }
    useWhen(focused && endpoints !== null && found === undefined, () => {
        close();
        return undefined;
    });

    return kept === undefined ? (
        <WebhookSheet title={t("nav.settings.webhooks")}>
            <InlineFailure message={status.kind === "error" ? t("settings.webhooks.failed") : null} />
        </WebhookSheet>
    ) : (
        <AddressActions endpoint={kept} session={session} />
    );
}

function AddressActions({ endpoint, session }: { endpoint: WebhookEndpoint; session: WebhookSession }) {
    const t = useTranslation();
    const close = useCloseSheet();
    const canManage = useCanManageWebhooks();
    const { key } = useRoute();
    const open = useOpen();
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);

    const refuse = (message: string) => {
        setError(message);
        if (!open.current) {
            notifyFailure({ title: message });
        }
    };
    const fail = () => refuse(t("settings.webhooks.failed"));
    const failMint = () => {
        session.end();
        fail();
    };
    const onSettled = () => setBusy(false);

    const test = useAtomAction(testEndpointCommand, {
        onFailure: fail,
        onSettled,
        onSuccess: (sent) => {
            if (sent) {
                // Its row on the page says how the test went.
                close();
            } else {
                refuse(t("settings.webhooks.testSoon"));
            }
        },
    });
    const saveSecret = useAtomAction(setEndpointSecretCommand, {
        onFailure: failMint,
        onSettled,
        onSuccess: ({ saved, secret: value }) => {
            if (saved) {
                session.show({ kind: "signing", value }, key);
            } else {
                failMint();
            }
        },
    });
    const remove = useAtomAction(removeEndpointCommand, { onFailure: fail, onSettled });

    const start = (run: () => void) => {
        setError(null);
        setBusy(true);
        run();
    };

    const rotate = () => {
        if (session.begin()) {
            start(() => saveSecret({ endpointId: endpoint._id, secret: newSigningSecret() }));
        }
    };

    const confirmRemove = () =>
        Alert.alert(t("settings.webhooks.removeTitle"), t("settings.webhooks.removeBody"), [
            { style: "cancel", text: t("common.cancel") },
            {
                onPress: () => start(() => remove({ endpointId: endpoint._id })),
                style: "destructive",
                text: t("settings.webhooks.removeAction"),
            },
        ]);

    const address = endpointAddress(endpoint.url);

    return (
        <WebhookSheet title={address}>
            <Stack.Screen options={{ gestureEnabled: !busy }} />
            <InlineFailure message={error} />
            {/* The title cuts a long address before the end that tells it from another. */}
            <SettingsCard footer={address.length > TITLE_FITS ? address : undefined}>
                {canManage ? (
                    <>
                        <WebhookAction
                            disabled={busy}
                            label={t("settings.webhooks.test")}
                            onPress={() => start(() => test({ endpointId: endpoint._id }))}
                        />
                        <WebhookAction disabled={busy} label={t("settings.webhooks.newSecret")} onPress={rotate} />
                    </>
                ) : null}
                <WebhookAction
                    destructive
                    disabled={busy}
                    label={t("settings.webhooks.remove")}
                    onPress={confirmRemove}
                />
            </SettingsCard>
        </WebhookSheet>
    );
}
