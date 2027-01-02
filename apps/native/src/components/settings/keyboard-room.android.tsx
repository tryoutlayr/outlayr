import { Stack } from "expo-router";

import { useKeyboardRoom } from "@/hooks/use-keyboard-room";

import type { KeyboardRoom as KeyboardRoomBase } from "./keyboard-room";

// Set on the screen, not on a list, so it holds for whatever scrolls there, a detail pane included.
export const KeyboardRoom: typeof KeyboardRoomBase = ({ surface }) => {
    const paddingBottom = useKeyboardRoom();
    return <Stack.Screen options={{ contentStyle: { backgroundColor: surface, paddingBottom } }} />;
};
