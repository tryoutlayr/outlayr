import * as Schema from "effect/Schema";
import { useState } from "react";

import type { OriChat } from "@/hooks/use-ori-chats";
import { useOnMount, useTimers } from "@/lib/lifecycle";

import { ChatsSheet } from "./chats-sheet";
import { openOriChat } from "./open-chat";

const FIXTURES = ["empty", "failed", "loading", "many", "offline", "offline-list"] as const;
export const isChatsFixture = Schema.is(Schema.Literals(FIXTURES));

const HOUR_MS = 3_600_000;
const PAGE_SIZE = 30;
const DELETE_MS = 1200;
/** Its delete is refused, to show the row that stays. */
const REFUSED = "fixture-2";

const TITLES = [
    "Takenos y Farmatodo",
    "Desayuno",
    "Alquiler de enero",
    null,
    "Gasté 45 en el supermercado, 12 en la farmacia y 8 en el taxi de vuelta",
    "Cuenta en dólares",
    "Cena con Sofía",
] as const;

const COUNTS = [
    [2, 0],
    [0, 1],
    [0, 4],
    [0, 1],
    [1, 3],
    [0, 0],
    [0, 3],
] as const;

function fixtureChats(nowMs: number): OriChat[] {
    return Array.from({ length: 80 }, (_unused, index) => {
        const [waiting, saved] = COUNTS[index % COUNTS.length] ?? [0, 0];
        return {
            about: null,
            lastActiveAt: nowMs - index * 7 * HOUR_MS,
            saved,
            startedAt: nowMs - index * 7 * HOUR_MS,
            threadId: `fixture-${index + 1}`,
            title: TITLES[index % TITLES.length] ?? null,
            waiting,
        };
    });
}

export function FixtureChats({ state }: { state: (typeof FIXTURES)[number] }) {
    const timers = useTimers();
    const [chats, setChats] = useState(() => (state === "empty" ? [] : fixtureChats(Date.now())));
    const [shown, setShown] = useState(PAGE_SIZE);
    useOnMount(() => {
        openOriChat.show("fixture-1");
        return openOriChat.reset;
    });
    const waiting = state === "loading" || state === "offline" || state === "failed";
    return (
        <ChatsSheet
            chats={waiting ? undefined : chats.slice(0, shown)}
            failed={state === "failed"}
            loadMore={() => setShown((count) => count + PAGE_SIZE)}
            more={shown < chats.length}
            offline={state === "offline" || state === "offline-list"}
            overChat
            remove={(threadId) =>
                new Promise<void>((resolve, reject) => {
                    timers.after(DELETE_MS, () => {
                        if (threadId === REFUSED) {
                            reject(new Error("Refused by the fixture"));
                            return;
                        }
                        setChats((held) => held.filter((chat) => chat.threadId !== threadId));
                        resolve();
                    });
                })
            }
        />
    );
}
