import { useState } from "react";
import { AccessibilityInfo, Alert } from "react-native";

import type { OriChat, OriChats } from "@/hooks/use-ori-chats";
import { useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";

import type { ChatDeletion } from "./chat-row";
import { openOriChat } from "./open-chat";

/** Asks, deletes, and marks the row when it could not. */
export function useChatDeletion({ offline, remove }: Pick<OriChats, "offline" | "remove">) {
    const t = useTranslation();
    const haptics = useHaptics();
    const [deletions, setDeletions] = useState<ReadonlyMap<string, ChatDeletion>>(new Map());

    const mark = (threadId: string, deletion: ChatDeletion) =>
        setDeletions((current) => new Map(current).set(threadId, deletion));

    const refuse = (threadId: string, message: string) => {
        mark(threadId, "refused");
        haptics("error");
        AccessibilityInfo.announceForAccessibility(message);
    };

    const deleteChat = async (threadId: string) => {
        // A mutation sent without signal waits and runs later, long after the person was told it did not work.
        if (offline) {
            refuse(threadId, t("oriChats.deleteOffline"));
            return;
        }
        mark(threadId, "deleting");
        try {
            await remove(threadId);
        } catch {
            refuse(threadId, t("oriChats.deleteFailed"));
            return;
        }
        const shown = openOriChat.get();
        if (shown.kind === "chat" && shown.threadId === threadId) {
            openOriChat.startNew();
        }
    };

    const confirmDelete = ({ saved, threadId, title, waiting }: OriChat) => {
        const body = [
            waiting > 0 ? t("oriChats.delete.waiting", { count: waiting }) : null,
            saved > 0 ? t("oriChats.delete.saved") : null,
            t("oriChats.delete.final"),
        ];
        Alert.alert(
            title === null ? t("oriChats.delete.titleUntitled") : t("oriChats.delete.title", { title }),
            body.filter((sentence) => sentence !== null).join(" "),
            [
                { style: "cancel", text: t("common.cancel") },
                {
                    onPress: () => {
                        void deleteChat(threadId);
                    },
                    style: "destructive",
                    text: t("common.delete"),
                },
            ]
        );
    };

    return { confirmDelete, deletions };
}
