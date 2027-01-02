import { useLocalSearchParams, useRouter } from "expo-router";
import { useRef, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { Ori } from "@/components/ori";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { useNow } from "@/data/use-now";
import { formatDayTitle } from "@/domain/dates";
import { ORI_FROM_CHATS } from "@/domain/ori-open";
import { useLongWait } from "@/hooks/use-long-wait";
import { useOriChats } from "@/hooks/use-ori-chats";
import type { OriChat, OriChats } from "@/hooks/use-ori-chats";
import { useScreenReader } from "@/hooks/use-screen-reader";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useWhen } from "@/lib/lifecycle";
import { ChatRow } from "@/screens/ori-chats/chat-row";
import { chatDays } from "@/screens/ori-chats/day-rows";
import { isChatsFixture, useFixtureChats } from "@/screens/ori-chats/fixture";
import type { ChatsFixture } from "@/screens/ori-chats/fixture";
import { openOriChat, useOpenOriChat } from "@/screens/ori-chats/open-chat";
import { ROW_LEAVES, ROWS_CLOSE } from "@/screens/ori-chats/rows-motion";
import { useChatDeletion } from "@/screens/ori-chats/use-chat-deletion";

const ORI_SIZE = 78;
/** How far from the end the next page is asked for. */
const NEAR_END = 600;

export function Conversations() {
    const { fixture } = useLocalSearchParams<{ fixture?: string }>();
    return __DEV__ && isChatsFixture(fixture) ? <FixtureConversations state={fixture} /> : <SavedConversations />;
}

function FixtureConversations({ state }: { state: ChatsFixture }) {
    return <ConversationsPage {...useFixtureChats(state)} />;
}

function SavedConversations() {
    return <ConversationsPage {...useOriChats({ everywhere: true })} />;
}

function ConversationsPage(props: OriChats) {
    const t = useTranslation();
    const { chats, loadingMore, loadMore, more } = props;
    const { height } = useWindowDimensions();
    const seen = useRef({ bottom: height, list: 0 });
    const [nearEnd, setNearEnd] = useState(false);
    const measure = (change: Partial<typeof seen.current>) => {
        seen.current = { ...seen.current, ...change };
        setNearEnd(seen.current.list - seen.current.bottom < NEAR_END);
    };

    // An erase still on its way to the server can hide a whole page, which moves nothing on the screen.
    useWhen(more && !loadingMore && (nearEnd || chats?.length === 0), () => {
        loadMore();
        return undefined;
    });

    return (
        <AreaPage
            area="automation"
            header={<Header {...props} />}
            onScroll={({ nativeEvent: { contentOffset, layoutMeasurement } }) =>
                measure({ bottom: contentOffset.y + layoutMeasurement.height })
            }
            title={t("oriChats.title")}
        >
            {chats === undefined || chats.length === 0 ? null : (
                <View onLayout={({ nativeEvent }) => measure({ list: nativeEvent.layout.height })}>
                    <Days {...props} chats={chats} />
                </View>
            )}
        </AreaPage>
    );
}

function Header({ chats, failed, more, offline }: OriChats) {
    const t = useTranslation();
    const screenReader = useScreenReader();
    const count = chats?.length ?? 0;
    const empty = chats !== undefined && count === 0 && !more;
    const slow = useLongWait(count === 0 && !empty && !failed && !offline);
    let words: { caption?: string; title: string } | null = slow ? { title: t("oriChats.loading") } : null;
    if (count > 0) {
        words = {
            // A left swipe moves a screen reader to the item before.
            caption: t(screenReader ? "oriChats.actionsHint" : "oriChats.swipeHint"),
            title: t("oriChats.count", { count, shown: `${count}${more ? "+" : ""}` }),
        };
    } else if (failed) {
        words = { caption: t("oriChats.page.failed.body"), title: t("oriChats.page.failed.title") };
    } else if (empty) {
        words = { caption: t("oriChats.empty.body"), title: t("oriChats.empty.title") };
    } else if (offline) {
        words = { caption: t("oriChats.page.offline.body"), title: t("oriChats.page.offline.title") };
    }
    return (
        <View accessibilityLiveRegion="polite" style={{ minHeight: ORI_SIZE }}>
            {words === null ? null : <AreaPicture art={<Ori pose="happy" size={ORI_SIZE} />} {...words} />}
        </View>
    );
}

function Days({ chats, offline, remove }: OriChats & { chats: readonly OriChat[] }) {
    const { language } = useLanguage();
    const router = useRouter();
    const zone = useLedgerZone(useDatabase());
    const nowMs = useNow();
    const open = useOpenOriChat();
    const { confirmDelete, deletions } = useChatDeletion({ offline, remove });

    return chatDays(chats, zone).map((day) => (
        <Animated.View exiting={ROW_LEAVES} key={day.dayMs} layout={ROWS_CLOSE}>
            <SettingsCard title={formatDayTitle(new Date(day.dayMs), new Date(nowMs), language, zone)}>
                {day.chats.map((chat) => (
                    <ChatRow
                        chat={chat}
                        deletion={deletions.get(chat.threadId)}
                        key={chat.threadId}
                        offline={offline}
                        onDelete={() => confirmDelete(chat)}
                        onOpen={() => {
                            openOriChat.show(chat.threadId);
                            router.push(ORI_FROM_CHATS);
                        }}
                        open={open.kind === "chat" && open.threadId === chat.threadId}
                        zone={zone}
                    />
                ))}
            </SettingsCard>
        </Animated.View>
    ));
}
