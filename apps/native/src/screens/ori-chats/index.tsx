import { useLocalSearchParams } from "expo-router";

import { useOriChats } from "@/hooks/use-ori-chats";

import { ChatsSheet } from "./chats-sheet";
import { isChatsFixture, useFixtureChats } from "./fixture";
import type { ChatsFixture } from "./fixture";

export function OriChatsScreen() {
    const { fixture } = useLocalSearchParams<{ fixture?: string }>();
    return __DEV__ && isChatsFixture(fixture) ? <FixtureChats state={fixture} /> : <SavedChats />;
}

function FixtureChats({ state }: { state: ChatsFixture }) {
    return <ChatsSheet {...useFixtureChats(state)} />;
}

function SavedChats() {
    return <ChatsSheet {...useOriChats({ everywhere: false })} />;
}
