import { useLocalSearchParams } from "expo-router";

import { useOriChats } from "@/hooks/use-ori-chats";

import { ChatsSheet } from "./chats-sheet";
import { FixtureChats, isChatsFixture } from "./fixture";

export function OriChatsScreen() {
    const { fixture, from } = useLocalSearchParams<{ fixture?: string; from?: string }>();
    return __DEV__ && isChatsFixture(fixture) ? (
        <FixtureChats state={fixture} />
    ) : (
        <SavedChats overChat={from !== "settings"} />
    );
}

function SavedChats({ overChat }: { overChat: boolean }) {
    return <ChatsSheet {...useOriChats({ everywhere: !overChat })} overChat={overChat} />;
}
