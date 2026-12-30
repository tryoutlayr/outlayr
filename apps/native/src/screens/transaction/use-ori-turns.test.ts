// @vitest-environment jsdom
import type { UIMessage } from "@tanstack/ai-react";
import { renderHook } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";

import { migratedDatabase } from "@/db/test-database";
import { createOriLine } from "@/state/ori-line";

import { useOriTurns } from "./use-ori-turns";

vi.mock("@/data/ori-saved-rows", () => ({ useOriSavedRows: () => new Map() }));
vi.mock("@/state/ori-outcomes", () => ({ useOriOutcomes: () => ({ complete: true, outcomes: [] }) }));

const said = (id: string): UIMessage => ({ id, parts: [{ content: id, type: "text" }], role: "user" });
const heard = (id: string, content: string): UIMessage => ({
    id,
    parts: [{ content, type: "text" }],
    role: "assistant",
});

test("keeps the finished turns the same objects while the next reply arrives", () => {
    const db = migratedDatabase();
    const { get } = createOriLine("chat", {
        isNew: () => false,
        recorded: () => undefined,
        report: () => ({ outcomes: [], today: "2026-12-28" }),
        token: () => Promise.resolve(null),
        url: "",
    });
    const openedAt = new Date();
    const { rerender, result } = renderHook(
        ({ reply }) =>
            useOriTurns(db, {
                chat: { threadId: "chat", userId: "ana" },
                currency: "USD",
                facts: get(),
                messages: [said("one"), heard("a", "done"), said("two"), heard("b", reply)],
                mine: false,
                openedAt,
                server: null,
                working: true,
            }),
        { initialProps: { reply: "" } }
    );
    const [first] = result.current.turns;
    rerender({ reply: "The coffee" });
    expect(result.current.turns).toHaveLength(2);
    expect(result.current.turns[0]).toBe(first);
});
