import { Stack, useRouter } from "expo-router";
import type { Href } from "expo-router";
import { Platform } from "react-native";

import { ScreenHeader } from "@/components/screen-header";
import { toolbarIcon } from "@/components/toolbar-icons";
import { useTranslation } from "@/i18n/context";

import { HISTORY_ICON, NEW_CHAT_ICON } from "./chat-toolbar-icons";

// SAFETY: the route ships with the list of saved chats, and typed routes only know the files of this branch.
const HISTORY = "/transactions/ori-chats" as Href;

/** Its route starts with the bar on. iOS remounts a modal whose bar appears later, and the chat would start over. */
export function OriChatToolbar({
    closeDisabled = false,
    onClose,
    onNewChat,
}: {
    closeDisabled?: boolean;
    onClose: () => void;
    onNewChat: () => void;
}) {
    const router = useRouter();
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
                <Stack.Toolbar.Button accessibilityLabel={t("chat.history")} onPress={() => router.push(HISTORY)}>
                    <Stack.Toolbar.Icon {...HISTORY_ICON} />
                </Stack.Toolbar.Button>
                <Stack.Toolbar.Button accessibilityLabel={t("chat.new")} onPress={onNewChat}>
                    <Stack.Toolbar.Icon {...NEW_CHAT_ICON} />
                </Stack.Toolbar.Button>
            </Stack.Toolbar>
        </>
    );
}
