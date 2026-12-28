// @vitest-environment jsdom
import { renderHook, waitFor } from "@testing-library/react";
import * as Effect from "effect/Effect";
import { useState } from "react";
import { expect, test, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import type { PlanRow } from "@/domain/ori-plan";
import type { PlanStep } from "@/lib/cloud-ai";

import { useAccountBrands } from "./use-account-brands";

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
    const steps: PlanStep[] = [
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
    ];
    // Another account is already called Zorro Bank, so the suggestion is dropped and the row stays as it was.
    const rows: PlanRow[] = [
        {
            choice: null,
            key: "account:soro bank",
            name: "Soro Bank",
            problem: null,
            steps: [0],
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
    ];
    const read = vi.fn();
    const { result } = renderHook(() => {
        const [, setRevision] = useState(0);
        return useAccountBrands({} as Database, {
            reread: () => {
                read();
                if (read.mock.calls.length > 5) {
                    throw new Error("Reads the plan on every render");
                }
                setRevision((revision) => revision + 1);
            },
            rows: [...rows],
            saving: false,
            steps,
        });
    });
    await waitFor(() => expect(result.current.get("account:soro bank")).toStrictEqual({ kind: "none" }));
    expect(read).toHaveBeenCalledOnce();
});
