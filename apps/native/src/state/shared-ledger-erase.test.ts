import type { DefaultFunctionArgs, FunctionReference } from "convex/server";
import { makeFunctionReference } from "convex/server";
import { isNull } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as AtomRegistry from "effect/reactivity/AtomRegistry";
import { beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { asCloudCall } from "@/lib/fake-cloud";

import {
    authenticatedAs,
    seedAuthUser,
    seedProUser,
    syncHarness,
} from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";

const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const LOOK = { customColor: null, emoji: "🏠", icon: null, imageColor: null, imageKey: null, name: "Home" };
const AT = new Date("2026-03-04T10:00:00.000Z");

let mockProfile: string | undefined;
let mockJoined: string[] = [];
let mockAccount: SeededIdentity;
let mockServer: ReturnType<typeof syncHarness>;

vi.mock("@/lib/active-profile", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/active-profile")>()),
    activeProfileId: () => mockProfile,
}));
vi.mock("@/lib/joined-profiles", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/joined-profiles")>()),
    activeLedgerIsJoined: () => mockProfile !== undefined && mockJoined.includes(mockProfile),
    isJoinedProfile: (id: string) => mockJoined.includes(id),
}));
vi.mock("expo-notifications", () => ({}));
vi.mock("@/lib/photo-storage", () => ({ photoFiles: {} }));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudMutation: (path: string, args: DefaultFunctionArgs) =>
        asCloudCall(() =>
            authenticatedAs(mockServer, mockAccount).mutation(makeFunctionReference<"mutation">(path), args)
        )(),
    cloudQuery: (query: FunctionReference<"query">, args: DefaultFunctionArgs) =>
        asCloudCall(() => authenticatedAs(mockServer, mockAccount).query(query, args))(),
}));

import { buildArchive } from "@/data/archive-core";
import { closeProfileRegistry, openProfileRegistry } from "@/data/profile-registry";
import { runSync } from "@/data/sync-engine-core";
import { setSyncEnabled } from "@/data/sync-outbox-core";
import type { Database } from "@/db/client";
import { budgets, profiles, transactions } from "@/db/schema";
import { migratedDatabase } from "@/db/test-database";
import { syncTransport } from "@/lib/cloud-sync";
import { photoFiles } from "@/lib/photo-storage";
import { appRuntime } from "@/lib/runtime";

import { api } from "../../../../packages/backend/convex/_generated/api";
import { eraseDataCommand, LedgerNotOwnedError } from "./lifecycle-commands";
import { restoreFromArchiveCommand } from "./settings-flow-commands";

interface Phone {
    account: SeededIdentity;
    joined: string[];
    ledger: Database;
    personal: Database;
}

async function phoneOf(account: SeededIdentity, holds: { joined?: string; own?: string }): Promise<Phone> {
    const personal = migratedDatabase();
    if (holds.own !== undefined) {
        await personal.insert(profiles).values({ dateCreated: AT, id: holds.own, name: "Home", updatedAt: AT });
    }
    const ledger = migratedDatabase();
    await Effect.runPromise(setSyncEnabled(ledger, true));
    return { account, joined: holds.joined === undefined ? [] : [holds.joined], ledger, personal };
}

/** The registry, the joined list and the session are per device, so each step runs with one phone in hand. */
async function pickUp(phone: Phone) {
    await Effect.runPromise(closeProfileRegistry());
    mockProfile = undefined;
    await Effect.runPromise(openProfileRegistry(phone.personal));
    mockAccount = phone.account;
    mockJoined = phone.joined;
    mockProfile = HOME;
}

async function sync(phone: Phone) {
    await pickUp(phone);
    await Effect.runPromise(runSync(phone.ledger, syncTransport()));
}

const residue = { clearSpotlight: () => Effect.void, clearStoredPhotos: () => undefined };

async function erase(phone: Phone, scope: "everything" | "transactions") {
    await pickUp(phone);
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const result = await eraseDataCommand.run(registry, { billingId: null, db: phone.ledger, residue, scope });
    registry.dispose();
    return result;
}

async function restoreEmptyArchive(phone: Phone) {
    const document = await Effect.runPromise(buildArchive(migratedDatabase(), AT));
    await pickUp(phone);
    const registry = AtomRegistry.make({ initialValues: [[appRuntime.layer, Layer.empty]] });
    const result = await restoreFromArchiveCommand.run(registry, {
        db: phone.ledger,
        document,
        files: photoFiles,
        writePhotos: () => undefined,
    });
    registry.dispose();
    return result;
}

const refusal = (result: AsyncResult.AsyncResult<unknown, unknown>) =>
    AsyncResult.isFailure(result) ? Cause.squash(result.cause) : null;

async function ledgerOn({ ledger }: Phone) {
    const entries = await ledger.select().from(transactions).where(isNull(transactions.deletedAt));
    const plans = await ledger.select().from(budgets).where(isNull(budgets.deletedAt));
    return [...entries.map((row) => row.note), ...plans.map((row) => row.name)];
}

describe("erasing a shared profile", () => {
    let owner: Phone;
    let member: Phone;

    beforeEach(async () => {
        vi.stubEnv("PROFILE_SHARING", "true");
        mockServer = syncHarness();
        owner = await phoneOf(await seedProUser(mockServer), { own: HOME });
        await owner.ledger.insert(transactions).values({
            amount: 900,
            date: AT,
            day: AT,
            id: "rent",
            income: false,
            month: AT,
            note: "Rent",
            updatedAt: AT,
        });
        await owner.ledger.insert(budgets).values({ amount: 300, id: "food", name: "Food", type: 3, updatedAt: AT });
        await sync(owner);

        const guest = await seedAuthUser(mockServer);
        const { code } = await authenticatedAs(mockServer, owner.account).mutation(api.profileSharing.createInvite, {
            look: LOOK,
            profileId: HOME,
        });
        await authenticatedAs(mockServer, guest).mutation(api.profileSharing.claim, { code });
        member = await phoneOf(guest, { joined: HOME });
        await sync(member);
    });

    it.each(["transactions", "everything"] as const)("refuses a member who erases %s", async (scope) => {
        await expect(ledgerOn(member)).resolves.toStrictEqual(["Rent", "Food"]);

        expect(refusal(await erase(member, scope))).toBeInstanceOf(LedgerNotOwnedError);

        await sync(member);
        await sync(owner);
        await expect(ledgerOn(owner)).resolves.toStrictEqual(["Rent", "Food"]);
        await expect(ledgerOn(member)).resolves.toStrictEqual(["Rent", "Food"]);
    });

    it("refuses a member who restores an archive", async () => {
        expect(refusal(await restoreEmptyArchive(member))).toBeInstanceOf(LedgerNotOwnedError);
        await expect(ledgerOn(member)).resolves.toStrictEqual(["Rent", "Food"]);
    });

    it("refuses when the device cannot tell whose profile is open", async () => {
        expect(refusal(await erase({ ...member, joined: [] }, "everything"))).toBeInstanceOf(LedgerNotOwnedError);
    });

    it("syncs the owner's erase to a member's phone", async () => {
        expect(refusal(await erase(owner, "everything"))).toBeNull();

        await sync(owner);
        await sync(member);
        await expect(ledgerOn(owner)).resolves.toStrictEqual([]);
        await expect(ledgerOn(member)).resolves.toStrictEqual([]);
    });
});
