// @vitest-environment jsdom
import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { act, render } from "@testing-library/react";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { Text } from "react-native";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { completeAdoption } from "@/data/ledger-adoption";
import { openProfileRegistry } from "@/data/profile-registry";
import { drainOutbox } from "@/data/sync-engine-core";
import type { WireRow } from "@/data/sync-engine-core";
import { setSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { RESUME_ADOPTION } from "@/domain/ledger-adoption";
import { signOutCommand } from "@/state/cloud-commands";

import { LedgerAdoptionProvider } from "./ledger-adoption";
import { appRuntime } from "./runtime";

let mockDb: Database;
let mockAccount: string | null = null;
let mockRegion = "US";
let mockPlanPending = false;

vi.mock("@/contexts/local-data-context", () => ({ useDatabase: () => mockDb }));
vi.mock("@/lib/auth-session", () => ({ useAuthSession: () => ({ accountId: mockAccount }) }));
vi.mock("@/data/app-meta", async () => {
    const { Meta: meta } = await import("@/data/app-meta-core");
    return { useMeta: (db: Database, name: Parameters<typeof meta.getSync>[1]) => meta.getSync(db, name) };
});
vi.mock("@/hooks/use-pro-locked", () => ({ useProLocked: () => true, useProPending: () => mockPlanPending }));
vi.mock("@/hooks/use-region-code", () => ({ useRegionCode: () => mockRegion }));
vi.mock("expo-notifications", () => ({}));
vi.mock("expo-file-system", async (importOriginal) => ({
    ...(await importOriginal<typeof import("expo-file-system")>()),
    File: vi.fn(),
    Paths: {},
}));
vi.mock("@/lib/active-profile", () => ({ activeProfileId: () => undefined, readProfileSwitch: () => [] }));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));

const run = Effect.runPromise;
const AT = new Date("2026-03-04T10:00:00.000Z");

const add = (id: string) =>
    mockDb
        .insert(transactions)
        .values({ amount: 9, date: AT, day: AT, id, income: false, month: AT, updatedAt: new Date() });

/** The entries a pass sends. */
async function sent() {
    const rows: WireRow[] = [];
    await run(
        drainOutbox(mockDb, (batch) =>
            Effect.sync(() => {
                rows.push(...batch.rows);
                return { accepted: batch.rows.length, nextSeq: 1, skipped: 0 };
            })
        )
    );
    return rows.flatMap(({ localId, table }) => (table === "transactions" ? [localId] : [])).toSorted();
}

describe("an own ledger after signing out", () => {
    let registry: AtomRegistry.AtomRegistry;

    const appAs = async (account: string | null) => {
        mockAccount = account;
        const screen = await render(
            <RegistryContext value={registry}>
                <LedgerAdoptionProvider>
                    <Text>Log</Text>
                </LedgerAdoptionProvider>
            </RegistryContext>
        );
        await act(async () => {
            await new Promise((resolve) => {
                setTimeout(resolve, 50);
            });
        });
        screen.unmount();
    };

    const signOut = (account = "ana") => {
        const client: object = { signOut: () => Promise.resolve() };
        return signOutCommand.run(registry, {
            accountId: account,
            allowLocal: () => undefined,
            // SAFETY: a sign-out only calls this one method of the client.
            client: client as Parameters<typeof signOutCommand.run>[1]["client"],
            db: mockDb,
            navigateToLedger: () => undefined,
        });
    };

    beforeEach(async () => {
        mockRegion = "US";
        mockPlanPending = false;
        registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
        mockDb = migratedDatabase();
        await run(openProfileRegistry(mockDb));
        await run(completeAdoption(mockDb, null, RESUME_ADOPTION, "ana"));
        await add("synced");
        await sent();
        await add("unsent");
    });

    it("sends what was waiting, and what was written meanwhile, when the same account is back", async () => {
        await signOut();
        await appAs(null);
        await add("signed-out");
        await expect(sent()).resolves.toStrictEqual([]);

        await appAs("ana");

        await expect(sent()).resolves.toStrictEqual(["signed-out", "unsent"]);
        await expect(sent()).resolves.toStrictEqual([]);
    });

    it("sends nothing by itself once someone else signed in between", async () => {
        await signOut();
        await appAs("luis");
        await add("by luis");
        await appAs(null);
        await appAs("ana");

        await expect(sent()).resolves.toStrictEqual([]);
    });

    it("still resumes when someone else signed in and left before the ledger opened", async () => {
        await signOut();
        mockRegion = "GB";
        mockPlanPending = true;
        await appAs("luis");
        await signOut("luis");
        mockPlanPending = false;
        await appAs("ana");

        await expect(sent()).resolves.toStrictEqual(["unsent"]);
    });

    it("leaves sync off when the person had turned it off", async () => {
        await run(setSyncEnabled(mockDb, false));
        await signOut();
        await appAs("ana");

        expect(Meta.getSync(mockDb, "syncEnabled")).toBe(false);
    });
});
