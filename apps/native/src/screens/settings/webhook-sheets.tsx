import { Stack, useLocalSearchParams, useRouter } from "expo-router";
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
import { useDatabase } from "@/contexts/local-data-context";
import { useSyncStatus } from "@/data/use-sync-status";
import { useKeyboardHeight } from "@/hooks/use-keyboard-height";
import { useLongWait } from "@/hooks/use-long-wait";
import { useProEntitled } from "@/hooks/use-pro-locked";
import { useWebhookStatus } from "@/hooks/use-webhook-status";
import { useTranslation } from "@/i18n/context";
import { useOnChange, useOnMount, useOnUnmount } from "@/lib/lifecycle";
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

import { WebhookAction } from "./webhook-action";
import { webhookMint } from "./webhook-mint";
import type { ShownSecret } from "./webhook-mint";

const ANDROID = Platform.OS === "android";
const SHEET_BOTTOM = 28;
const WEBHOOKS_ROUTE = "/settings/integrations/webhooks";

/** `fitToContents` measures the body, so nothing here takes `flex-1`. */
function WebhookSheet({ children, title }: { children: ReactNode; title: string }) {
    const headerHeight = useContext(HeaderHeightContext) ?? 0;
    const paddingBottom = useSheetBottomPadding(SHEET_BOTTOM);
    const { height } = useWindowDimensions();
    const { top } = useSafeAreaInsets();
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
                // Android lifts the sheet over the keyboard without shrinking it.
                style={{ maxHeight: height - top - SHEET_CARD_GAP - (ANDROID ? SHEET_HEADER_HEIGHT + keyboard : 0) }}
            >
                {children}
            </ScrollView>
        </View>
    );
}

/** Shows a secret in the sheet that asked for it, or in one of its own when that sheet is gone. */
function useSecret() {
    const router = useRouter();
    const [secret, setSecret] = useState<ShownSecret | null>(null);
    const open = useRef(true);
    useOnMount(() => {
        open.current = true;
        return () => {
            open.current = false;
        };
    });
    const show = (next: ShownSecret) => {
        if (open.current) {
            setSecret(next);
        } else if (webhookMint.handOver(next)) {
            router.push(`${WEBHOOKS_ROUTE}/secret`);
        }
    };
    return { open, secret, show };
}

function SecretSheet({ secret }: { secret: ShownSecret }) {
    const t = useTranslation();
    const [copied, setCopied] = useState(false);
    useOnUnmount(webhookMint.end);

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

/** A secret whose own sheet is not open: a new token, or one that arrived after its sheet closed. */
export function WebhookSecretSheet() {
    const router = useRouter();
    const [secret] = useState(webhookMint.waiting);
    // Reached by a link there is no secret to show, and nothing here may make one.
    useOnMount(() => {
        if (secret === null) {
            router.dismissTo(WEBHOOKS_ROUTE);
        }
        return undefined;
    });
    return secret === null ? null : <SecretSheet secret={secret} />;
}

export function AddWebhookSheet() {
    const t = useTranslation();
    const colors = useColors();
    const { open, secret, show } = useSecret();
    const [url, setUrl] = useState("");
    const [error, setError] = useState<string | null>(null);
    const [busy, setBusy] = useState(false);
    const slow = useLongWait(busy);

    const refuse = (message: string) => {
        webhookMint.end();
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
                    show({ kind: "signing", value });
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
        if (!webhookMint.begin()) {
            return;
        }
        setError(null);
        setBusy(true);
        addEndpoint({ secret: newSigningSecret(), url: url.trim() });
    };

    if (secret !== null) {
        return <SecretSheet secret={secret} />;
    }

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
                    disabled={busy || url.trim() === ""}
                    label={t("settings.webhooks.add")}
                    onPress={submit}
                />
            </View>
        </WebhookSheet>
    );
}

export function WebhookAddressSheet() {
    const { id } = useLocalSearchParams<{ id?: string }>();
    const router = useRouter();
    const entitled = useProEntitled();
    const syncOn = useSyncStatus(useDatabase()).enabled;
    const status = useWebhookStatus();
    const endpoints = status.kind === "ready" ? status.status.endpoints : null;
    const found = endpoints?.find((endpoint) => endpoint._id === id);
    // A removed address leaves the status before the sheet has closed.
    const [kept, setKept] = useState(found);
    if (found !== undefined && found !== kept) {
        setKept(found);
    }
    const gone = endpoints !== null && found === undefined;
    const close = () => router.dismissTo(WEBHOOKS_ROUTE);
    useOnMount(() => {
        if (gone) {
            close();
        }
        return undefined;
    });
    useOnChange([gone], ([now]) => {
        if (now) {
            close();
        }
        return undefined;
    });

    return kept === undefined ? null : <AddressActions canManage={entitled && syncOn} endpoint={kept} onDone={close} />;
}

export function AddressActions({
    canManage,
    endpoint,
    onDone,
}: {
    canManage: boolean;
    endpoint: WebhookEndpoint;
    onDone: () => void;
}) {
    const t = useTranslation();
    const { open, secret, show } = useSecret();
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
        webhookMint.end();
        fail();
    };
    const onSettled = () => setBusy(false);

    const test = useAtomAction(testEndpointCommand, {
        onFailure: fail,
        onSettled,
        onSuccess: (sent) => {
            if (!sent) {
                refuse(t("settings.webhooks.testSoon"));
            } else if (open.current) {
                // Its row on the page says how the test went.
                onDone();
            }
        },
    });
    const saveSecret = useAtomAction(setEndpointSecretCommand, {
        onFailure: failMint,
        onSettled,
        onSuccess: ({ saved, secret: value }) => {
            if (saved) {
                show({ kind: "signing", value });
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
        if (webhookMint.begin()) {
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

    if (secret !== null) {
        return <SecretSheet secret={secret} />;
    }

    return (
        <WebhookSheet title={endpointAddress(endpoint.url)}>
            <Stack.Screen options={{ gestureEnabled: !busy }} />
            <InlineFailure message={error} />
            <SettingsCard>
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
