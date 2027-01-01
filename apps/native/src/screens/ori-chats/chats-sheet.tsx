import { AnimatedLegendList } from "@legendapp/list/reanimated";
import { useRouter } from "expo-router";
import { Platform, View } from "react-native";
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
import { useLongWait } from "@/hooks/use-long-wait";
import type { OriChat, OriChats } from "@/hooks/use-ori-chats";
import { useLanguage, useTranslation } from "@/i18n/context";
import { EASE_OUT } from "@/theme/motion";

import { ChatRow } from "./chat-row";
import { dayRows } from "./day-rows";
import type { DayRow } from "./day-rows";
import { openOriChat, useOpenOriChat } from "./open-chat";
import { useChatDeletion } from "./use-chat-deletion";

const ROWS_CLOSE = LinearTransition.duration(220).easing(EASE_OUT);
/** Android lays the sheet out at its full height, so centred text would sit behind the navigation bar at rest. */
const TOP_ON_ANDROID = "android:justify-start android:pt-14";

/** Over the chat screen, so a pick only has to go back to it. */
export function ChatsSheet(props: OriChats) {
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

function SheetBody(props: OriChats) {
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

function ChatList({ chats, loadMore, offline, remove }: OriChats & { chats: readonly OriChat[] }) {
    const { language } = useLanguage();
    const router = useRouter();
    const insets = useSafeAreaInsets();
    const zone = useLedgerZone(useDatabase());
    const nowMs = useNow();
    const open = useOpenOriChat();
    const { deletions, confirmDelete } = useChatDeletion({ offline, remove });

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
                        }}
                        open={open.kind === "chat" && open.threadId === row.chat.threadId}
                        zone={zone}
                    />
                )
            }
        />
    );
}
