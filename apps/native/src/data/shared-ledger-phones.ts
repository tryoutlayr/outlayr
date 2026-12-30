import { makeFunctionReference } from "convex/server";
import { asc } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { expect, vi } from "vite-plus/test";

import type { Database } from "@/db/client";
import {
    accounts,
    budgetPlans,
    budgets,
    categories,
    installmentAllocations,
    installmentPlans,
    installments,
    mainBudget,
    outsideMoves,
    outsidePayments,
    savingsGoals,
    tags,
    transactionAttachments,
    transactionPhotos,
    transactionSplits,
    transactions,
    transactionTags,
    transfers,
} from "@/db/schema";
import { transactionalDatabase } from "@/db/test-database";
import { asCloudCall } from "@/lib/fake-cloud";

import { expandPage } from "../../../../packages/backend/confect/lib/compactSync";
import {
    authenticatedAs,
    seedAuthUser,
    seedProUser,
    syncHarness,
} from "../../../../packages/backend/confect/test.helpers";
import type { SeededIdentity } from "../../../../packages/backend/confect/test.helpers";
import { api } from "../../../../packages/backend/convex/_generated/api";
import { drainOutbox, runSync } from "./sync-engine-core";
import type { PullFn, PushFn } from "./sync-engine-core";
import { enableSyncForAccount } from "./sync-outbox-core";

export const HOME = "0b8f3c3e-6a51-4c4e-9f3b-2a7d5e1c9a10";
const LOOK = { customColor: null, emoji: "🏠", icon: null, imageColor: null, imageKey: null, name: "Home" };

const TABLES = {
    accounts,
    budgetPlans,
    budgets,
    categories,
    installmentAllocations,
    installmentPlans,
    installments,
    mainBudget,
    outsideMoves,
    outsidePayments,
    savingsGoals,
    tags,
    transactionAttachments,
    transactionPhotos,
    transactionSplits,
    transactionTags,
    transactions,
    transfers,
};

export interface Phone {
    account: SeededIdentity;
    db: Database;
    /** The next push reaches the server and its answer is lost, so the phone sends the batch again. */
    loseAnswer: () => void;
    /** Sends what is queued and reads nothing back. */
    push: () => Promise<number>;
    sync: () => Promise<number>;
}

type Server = ReturnType<typeof syncHarness>;

export async function phoneOf(server: Server, account: SeededIdentity): Promise<Phone> {
    const db = transactionalDatabase({ foreignKeys: false });
    await Effect.runPromise(enableSyncForAccount(db, account.userId));
    const session = authenticatedAs(server, account);
    let losing = false;
    const push: PushFn = (args) =>
        asCloudCall(async () => {
            const answer = await session.mutation(makeFunctionReference<"mutation">("sync:pushV2"), {
                ...args,
                profileId: HOME,
            });
            if (losing) {
                losing = false;
                throw new Error("offline");
            }
            return answer;
        })();
    const pull: PullFn = ({ tables, ...args }) =>
        asCloudCall(async () => {
            const page = await session.query(api.sync.pullSinceV2, {
                ...args,
                ...(tables && { tables: [...tables] }),
                compact: 2,
                profileId: HOME,
            });
            if (page === null) {
                return null;
            }
            const { cursor, hasMore, rows } = expandPage(page);
            return { cursor, hasMore, rows: [...rows] };
        })();
    return {
        account,
        db,
        loseAnswer: () => {
            losing = true;
        },
        push: () => Effect.runPromise(drainOutbox(db, push)),
        sync: async () => {
            const { pushed } = await Effect.runPromise(runSync(db, { pull, push }));
            return pushed;
        },
    };
}

/** Whole rows, tombstones included. `restoredAt` orders versions and is not something either person sees. */
export async function ledgerOn({ db }: Phone) {
    const tables = await Promise.all(
        Object.entries(TABLES).map(async ([name, table]) => {
            const rows = await db.select().from(table).orderBy(asc(table.id));
            return [name, rows.map((row) => ({ ...row, restoredAt: undefined }))] as const;
        })
    );
    return Object.fromEntries(tables);
}

/** Both phones hold the same rows and stop sending. A deleted expense takes its loan a round later. */
export async function settle(owner: Phone, member: Phone) {
    let sent = 1;
    for (let round = 0; sent > 0; round += 1) {
        expect(round).toBeLessThan(4);
        // oxlint-disable-next-line no-await-in-loop -- each round reads what the one before it sent.
        sent = (await member.sync()) + (await owner.sync());
    }
    await member.sync();
    const ledger = await ledgerOn(owner);
    await expect(ledgerOn(member)).resolves.toStrictEqual(ledger);
    return ledger;
}

/** An owner's profile with `fill` in it, and a member who joined it and holds a copy. */
export async function sharedPhones(fill: (owner: Phone) => Promise<void>) {
    vi.stubEnv("PROFILE_SHARING", "true");
    const server = syncHarness();
    const host = await seedProUser(server);
    const owner = await phoneOf(server, host);
    await fill(owner);
    await owner.sync();
    const guest = await seedAuthUser(server);
    const { code } = await authenticatedAs(server, host).mutation(api.profileSharing.createInvite, {
        look: LOOK,
        profileId: HOME,
    });
    await authenticatedAs(server, guest).mutation(api.profileSharing.claim, { code });
    const member = await phoneOf(server, guest);
    await member.sync();
    return { member, owner, server };
}
