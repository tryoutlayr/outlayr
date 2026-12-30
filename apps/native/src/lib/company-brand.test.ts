import * as Effect from "effect/Effect";
import { expect, test, vi } from "vite-plus/test";

import { migratedDatabase } from "@/db/test-database";

const server = vi.hoisted(() => ({ asked: 0, replies: [] as unknown[] }));

vi.mock("./convex", () => ({
    aiConsentArgs: () => ({}),
    cloudAction: () =>
        Effect.suspend(() => {
            server.asked += 1;
            const reply = server.replies.shift();
            return reply === undefined ? Effect.fail("offline") : Effect.succeed(reply);
        }),
    isCloudAuthenticated: () => true,
}));
vi.mock("@/data/settings-core", () => ({ readRemoteEnrichment: () => Effect.succeed(true) }));
vi.mock("@/i18n/device-language", () => ({ firstLocale: () => null }));

import { findCompanyBrand } from "./company-brand";

const ZORRO = { domain: "zorro.example", name: "Zorro Bank" };
const NOT_LOOKED = { answered: false, brand: null };
const NOTHING = { answered: true, brand: null };

test("remembers a brand, and nothing found for an hour, but never a failure or a refusal", async () => {
    vi.useFakeTimers({ now: 0, toFake: ["Date"] });
    const db = migratedDatabase();
    const ask = (company: string) => Effect.runPromise(findCompanyBrand(db, company));

    server.replies = [undefined, NOT_LOOKED, { answered: true, brand: ZORRO }];
    const answers = [await ask("Zorro"), await ask("Zorro"), await ask("Zorro"), await ask("Zorro")];
    expect(answers).toStrictEqual([null, null, ZORRO, ZORRO]);
    expect(server.asked).toBe(3);

    server.replies = [NOTHING, { answered: true, brand: ZORRO }];
    await expect(ask("Lobo")).resolves.toBeNull();
    await expect(ask("Lobo")).resolves.toBeNull();
    expect(server.asked).toBe(4);
    vi.setSystemTime(61 * 60_000);
    await expect(ask("Lobo")).resolves.toStrictEqual(ZORRO);
    vi.useRealTimers();
});
