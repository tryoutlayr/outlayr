import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useRouter } from "expo-router";
import { useState } from "react";
import { AccessibilityInfo, Alert, Platform, View } from "react-native";
import { LinearTransition } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { CloseToolbar } from "@/components/close-toolbar";
import { EmptyState, useMark } from "@/components/empty-state";
import { Bar, Hairline } from "@/components/empty-state-parts";
import { SheetHeader } from "@/components/sheet-header";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { formatDayTitle } from "@/domain/dates";
import { ORI_FROM_CHATS } from "@/domain/ori-open";
import { useLongWait } from "@/hooks/use-long-wait";
import type { OriChat, OriChats } from "@/hooks/use-ori-chats";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useHaptics } from "@/lib/use-haptics";
import { EASE_OUT } from "@/theme/motion";

import { ChatRow } from "./chat-row";
import type { ChatDeletion } from "./chat-row";
import { dayRows } from "./day-rows";
import type { DayRow } from "./day-rows";
import { openOriChat, useOpenOriChat } from "./open-chat";

const ROWS_CLOSE = LinearTransition.duration(220).easing(EASE_OUT);

/** Android lays the sheet out at its full height, so centred text would sit behind the navigation bar at rest. */
const TOP_ON_ANDROID = "android:justify-start android:pt-14";

interface ChatsSheetProps extends OriChats {
    /** The chat screen is behind the list, so a pick only has to go back to it. */
    overChat: boolean;
}

export function ChatsSheet(props: ChatsSheetProps) {
    const t = useTranslation();
    return (
        <View className="ios:bg-background flex-1" collapsable={false}>
            <SheetHeader title={t("oriChats.title")} />
            <CloseToolbar placement="right" />
            {/* react-native-screens resizes a ScrollView on a formSheet's first-child chain to the whole sheet. */}
            <View collapsable={false} />
            <View className="flex-1">
                <SheetBody {...props} />
            </View>
        </View>
    );
}

function SheetBody(props: ChatsSheetProps) {
    const t = useTranslation();
    const { chats, failed, offline } = props;
    if (chats !== undefined && chats.length > 0) {
        return <ChatList {...props} chats={chats} />;
    }
    if (failed) {
        return <Standing text={t("oriChats.failed")} />;
    }
    if (chats === undefined) {
        return offline ? <Standing text={t("oriChats.offline")} /> : <FirstLoad />;
    }
    return (
        <EmptyState
            body={t("oriChats.empty.body")}
            className={cn("ios:bg-background bg-transparent", TOP_ON_ANDROID)}
            mark={<ChatRows />}
            tier="takeover"
            title={t("oriChats.empty.title")}
        />
    );
}

function FirstLoad() {
    const t = useTranslation();
    return useLongWait(true) ? <Standing text={t("oriChats.loading")} /> : null;
}

function Standing({ text }: { text: string }) {
    return (
        <View className={cn("flex-1 items-center justify-center px-8", TOP_ON_ANDROID)}>
            <Text accessibilityLiveRegion="polite" className="text-body text-muted text-center">
                {text}
            </Text>
        </View>
    );
}

/** Two rows of the list this will become. */
function ChatRows() {
    const ink = useMark();
    return (
        <View className="w-full max-w-70">
            {[
                { line: 84, title: 132 },
                { line: 104, title: 96 },
            ].map(({ line, title }) => (
                <View key={title}>
                    <View className="flex-row items-center justify-between py-3.5">
                        <View className="gap-2">
                            <Bar width={title} />
                            <Bar height={6} opacity={0.6} width={line} />
                        </View>
                        <View style={{ backgroundColor: ink.fill, borderRadius: 3, height: 6, width: 28 }} />
                    </View>
                    <Hairline />
                </View>
            ))}
        </View>
    );
}

function ChatList({ chats, loadMore, offline, overChat, remove }: ChatsSheetProps & { chats: readonly OriChat[] }) {
    const t = useTranslation();
    const { language } = useLanguage();
    const router = useRouter();
    const haptics = useHaptics();
    const insets = useSafeAreaInsets();
    const zone = useLedgerZone(useDatabase());
    const nowMs = useNow();
    const open = useOpenOriChat();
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

    return (
        <AnimatedLegendList
            contentContainerStyle={{
                paddingBottom: Platform.OS === "android" ? insets.bottom + 16 : 24,
                paddingHorizontal: 20,
            }}
            contentInsetAdjustmentBehavior="automatic"
            data={dayRows(chats, zone)}
            // A row re-renders only on its own item or this.
            extraData={[deletions, offline, open, language, nowMs]}
            getItemType={(row: DayRow) => row.kind}
            itemLayoutAnimation={ROWS_CLOSE}
            keyExtractor={(row: DayRow) => row.key}
            // Android's sheet claims every vertical drag unless the list opts in.
            nestedScrollEnabled
            onEndReached={loadMore}
            // A recycled row would inherit the last one's open swipe.
            recycleItems={false}
            renderItem={({ item: row }: { item: DayRow }) =>
                row.kind === "day" ? (
                    <Text accessibilityRole="header" className="text-title font-sans-bold text-foreground pt-6 pb-1">
                        {formatDayTitle(new Date(row.dayMs), new Date(nowMs), language, zone)}
                    </Text>
                ) : (
                    <ChatRow
                        chat={row.chat}
                        deletion={deletions.get(row.chat.threadId)}
                        offline={offline}
                        onDelete={() => confirmDelete(row.chat)}
                        onOpen={() => {
                            openOriChat.show(row.chat.threadId);
                            router.back();
                            if (!overChat) {
                                router.push(ORI_FROM_CHATS);
                            }
                        }}
                        open={open.kind === "chat" && open.threadId === row.chat.threadId}
                        zone={zone}
                    />
                )
            }
        />
    );
}
