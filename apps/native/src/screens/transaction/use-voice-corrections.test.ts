// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { expect, test, vi } from "vite-plus/test";

import type { PlanReading, PlanRow } from "@/domain/ori-plan";
import type { Reviewed } from "@/hooks/use-voice-entry";

import { useVoiceCorrections } from "./use-voice-corrections";

const planned = (order: number): Reviewed<null> => ({
    phase: { changed: null, context: null, kind: "planned", order, plan: [], text: "" },
    said: null,
    threadId: "thread",
});

const opening = (name: string, brand: { domain: string; name: string } | null): PlanRow => ({
    choice: null,
    key: `account:${name}`,
    name,
    problem: null,
    write: {
        balance: 0,
        brand,
        company: name,
        currency: "USD",
        do: "addAccount",
        kind: "asset",
        maybe: null,
        misheard: false,
        name,
    },
});

const readingOf = (name: string, brand: { domain: string; name: string } | null = null): PlanReading => ({
    // Only read to rename a row, which nothing here does.
    ledger: {} as PlanReading["ledger"],
    locked: false,
    rows: [opening(name, brand)],
});

test("never puts the rows of one plan on another that took its place", () => {
    const [zorro, lobo] = [planned(1), planned(2)];
    const { rerender, result } = renderHook(
        ({ reading, reviewed }) =>
            useVoiceCorrections({
                phase: reviewed.phase,
                proposal: null,
                reading,
                reopen: vi.fn(),
                reviewed,
                sight: null,
                threadId: "thread",
            }),
        { initialProps: { reading: readingOf("Zorro"), reviewed: zorro } }
    );
    const shownRows = () => {
        const { shown } = result.current;
        return shown?.kind === "plan" ? shown.rows : [];
    };
    rerender({ reading: readingOf("Lobo"), reviewed: lobo });
    expect(shownRows()).toMatchObject([{ name: "Lobo" }]);

    const found = { domain: "lobo.example", name: "Lobo" };
    act(() => {
        result.current.replacePlan(readingOf("Lobo", found), lobo.phase);
    });
    expect(shownRows()).toMatchObject([{ name: "Lobo", write: { brand: found } }]);

    // The answer for Lobo lands after Zorro was opened again, and before the screen knows.
    act(() => {
        result.current.openUnsaved();
        result.current.replacePlan(readingOf("Lobo"), lobo.phase);
    });
    rerender({ reading: readingOf("Zorro"), reviewed: zorro });
    expect(shownRows()).toMatchObject([{ name: "Zorro" }]);
});
