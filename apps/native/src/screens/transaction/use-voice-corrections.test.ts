// @vitest-environment jsdom
import { act, renderHook } from "@testing-library/react";
import { useState } from "react";
import { expect, test } from "vite-plus/test";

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

/** Shows one plan at a time, and like the recorder opens an earlier one in the same update that asks for it. */
function usePlans(plans: readonly { reading: PlanReading; reviewed: Reviewed<null> }[]) {
    const [current, setCurrent] = useState(plans[0]);
    const reviewed = current?.reviewed ?? null;
    const corrections = useVoiceCorrections<null>({
        phase: reviewed?.phase ?? { kind: "idle" },
        proposal: null,
        reading: current?.reading ?? null,
        reopen: (next) => setCurrent(plans.find((plan) => plan.reviewed === next)),
        reviewed,
        sight: null,
        threadId: "thread",
    });
    return { ...corrections, show: setCurrent };
}

test("never puts the rows of one plan on another that took its place", () => {
    const zorro = { reading: readingOf("Zorro"), reviewed: planned(1) };
    const lobo = { reading: readingOf("Lobo"), reviewed: planned(2) };
    const plans = [zorro, lobo];
    const { result } = renderHook(() => usePlans(plans));
    const shownRows = () => {
        const { shown } = result.current;
        return shown?.kind === "plan" ? shown.rows : [];
    };
    act(() => result.current.show(lobo));
    const found = { domain: "lobo.example", name: "Lobo" };
    act(() => result.current.replacePlan(readingOf("Lobo", found), lobo.reviewed.phase));
    expect(shownRows()).toMatchObject([{ name: "Lobo", write: { brand: found } }]);

    // The answer for Lobo lands as Zorro is opened again.
    act(() => {
        result.current.openUnsaved();
        result.current.replacePlan(readingOf("Lobo", found), lobo.reviewed.phase);
    });
    expect(shownRows()).toMatchObject([{ name: "Zorro" }]);
});
