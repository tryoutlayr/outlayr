// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import * as Effect from "effect/Effect";
import { expect, test, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import type { PlanReading } from "@/domain/ori-plan";
import type { Reviewed } from "@/hooks/use-voice-entry";

import { useAccountBrands } from "./use-account-brands";
import { useVoiceCorrections } from "./use-voice-corrections";

const answers = vi.hoisted(() => new Map<string, { domain: string; name: string }>());

vi.mock("@/lib/company-brand", () => ({
    findCompanyBrand: (_db: unknown, company: string) => Effect.sync(() => answers.get(company) ?? null),
}));
vi.mock("@/lib/logo-cache", () => ({
    cachedLogoUri: () => null,
    logoCacheKey: (name: string) => name,
    readCachedLogo: () => Effect.succeed({ kind: "miss" }),
    staleLogo: () => null,
}));
vi.mock("@/lib/logo-fetch", () => ({ fetchMerchantImage: () => Effect.succeed({ kind: "none" }) }));

test("reads the plan once for an answer its row cannot take, instead of on every render", async () => {
    answers.set("Soro Bank", { domain: "zorro.example", name: "Zorro Bank" });
    const reviewed: Reviewed<null> = {
        phase: {
            changed: null,
            context: null,
            kind: "planned",
            order: 1,
            plan: [
                {
                    amount: null,
                    company: "Soro Bank",
                    currency: null,
                    do: "account",
                    how: "add",
                    isCredit: false,
                    matching: null,
                    name: "Soro Bank",
                },
            ],
            text: "",
        },
        said: null,
        threadId: "thread",
    };
    // Another account is already called Zorro Bank, so the suggestion is dropped and the row stays as it was.
    const readPlan = (): PlanReading => ({
        ledger: {} as PlanReading["ledger"],
        locked: false,
        rows: [
            {
                choice: null,
                key: "account:soro bank",
                name: "Soro Bank",
                problem: null,
                write: {
                    balance: 0,
                    brand: null,
                    company: "Soro Bank",
                    currency: "USD",
                    do: "addAccount",
                    kind: "asset",
                    maybe: null,
                    misheard: false,
                    name: "Soro Bank",
                },
            },
        ],
    });
    const shown = readPlan();
    const readAgain = vi.fn(() => {
        if (readAgain.mock.calls.length > 5) {
            throw new Error("Reads the plan on every render");
        }
        return readPlan();
    });
    const { result } = renderHook(() => {
        const corrections = useVoiceCorrections<null>({
            phase: reviewed.phase,
            proposal: null,
            reading: shown,
            reopen: () => undefined,
            reviewed,
            sight: null,
            threadId: "thread",
        });
        return useAccountBrands({} as Database, {
            // A new function every time, as when anything the plan is read against changed.
            readPlan: () => readAgain(),
            replacePlan: corrections.replacePlan,
            reviewed,
            saving: false,
            work: corrections.shown,
        });
    });
    await waitFor(() => expect(result.current.get("account:soro bank")).toStrictEqual({ kind: "none" }));
    expect(readAgain).toHaveBeenCalledOnce();
});
