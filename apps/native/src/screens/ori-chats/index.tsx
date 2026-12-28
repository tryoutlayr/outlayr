import { useLocalSearchParams } from "expo-router";

import { useOriChats } from "@/hooks/use-ori-chats";

import { ChatsSheet } from "./chats-sheet";
import { FixtureChats, isChatsFixture } from "./fixture";

export function OriChatsScreen() {
    const { fixture } = useLocalSearchParams<{ fixture?: string }>();
    return __DEV__ && isChatsFixture(fixture) ? <FixtureChats state={fixture} /> : <SavedChats />;
}

function SavedChats() {
    return <ChatsSheet {...useOriChats()} />;
}
