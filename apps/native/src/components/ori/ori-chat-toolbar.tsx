import { Stack, useRouter } from "expo-router";
import { Platform } from "react-native";

import { ScreenHeader } from "@/components/screen-header";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";

import { HISTORY_ICON, NEW_CHAT_ICON } from "./chat-toolbar-icons";

/** Its route starts with the bar on. iOS remounts a modal whose bar appears later, and the chat would start over. */
export function OriChatToolbar({
    closeDisabled = false,
    onClose,
    onNewChat,
}: {
    closeDisabled?: boolean;
    onClose: () => void;
    /** Missing while Ori is not available, when the chats can still be seen and deleted. */
    onNewChat?: () => void;
}) {
    const router = useRouter();
    const { billingId } = useAuthSession();
    const t = useTranslation();
    return (
        <>
            <ScreenHeader title={t("appIcon.ori.label")} />
            {/* On Android the modal's own X is the navigation icon. */}
            {Platform.OS === "android" ? null : (
                <Stack.Toolbar placement="left">
                    <Stack.Toolbar.Button
                        accessibilityLabel={t("common.close")}
                        disabled={closeDisabled}
                        onPress={onClose}
                    >
                        <Stack.Toolbar.Icon {...toolbarIcon("close")} />
                    </Stack.Toolbar.Button>
                </Stack.Toolbar>
            )}
            <Stack.Toolbar placement="right">
                {billingId === null ? null : (
                    <Stack.Toolbar.Button
                        accessibilityLabel={t("chat.history")}
                        onPress={() => router.push("/transactions/ori-chats")}
                    >
                        <Stack.Toolbar.Icon {...HISTORY_ICON} />
                    </Stack.Toolbar.Button>
                )}
                {onNewChat === undefined ? null : (
                    <Stack.Toolbar.Button accessibilityLabel={t("chat.new")} onPress={onNewChat}>
                        <Stack.Toolbar.Icon {...NEW_CHAT_ICON} />
                    </Stack.Toolbar.Button>
                )}
            </Stack.Toolbar>
        </>
    );
}
