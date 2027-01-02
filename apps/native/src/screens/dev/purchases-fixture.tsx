import { desc, isNull } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { useRouter } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { Meta } from "@/data/app-meta-core";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { useOnMount } from "@/lib/lifecycle";

const DAY_MS = 86_400_000;

const State = Schema.Literals(["added", "bank", "off", "ran", "working"]);
const isState = Schema.is(State);

const BANK_TEXT = "Chase\nCompra de $32,50 en Mercado Central con tu tarjeta ••0421.";

const stage = Effect.fn("PurchasesFixture.stage")(function* stage(db: Database, state: typeof State.Type) {
    const now = yield* Clock.currentTimeMillis;
    const ran = state === "ran" || state === "working";
    const newest = db
        .select({ id: transactions.id })
        .from(transactions)
        .where(isNull(transactions.deletedAt))
        .orderBy(desc(transactions.date))
        .limit(1)
        .get();
    yield* Meta.remove(db, ["lastWalletEntry", "walletLastRunAt"]);
    yield* Meta.set(db, "walletShortcutAdded", state === "added" || ran);
    if (ran) {
        yield* Meta.set(db, "walletLastRunAt", now);
    }
    if (state === "working" && newest) {
        yield* Meta.set(db, "lastWalletEntry", { at: now, txId: newest.id });
    }
    yield* Meta.set(
        db,
        "walletCards",
        state === "working"
            ? [
                  { lastAt: now, text: "Sapphire" },
                  { accountId: null, lastAt: now - DAY_MS, text: "Chase Debit" },
              ]
            : []
    );
    yield* Meta.set(
        db,
        "notificationTexts",
        state === "bank" ? [{ amountText: "$32,50", at: now, text: BANK_TEXT }] : []
    );
});

/**
 * Shortcuts cannot run on a simulator, so this writes what each of its runs leaves behind and opens the page.
 * `working` points at the newest entry in the ledger.
 */
export function PurchasesFixture({ open, state }: { open: boolean; state: string | undefined }) {
    return open ? <Staged state={state} /> : null;
}

function Staged({ state }: { state: string | undefined }) {
    const db = useDatabase();
    const router = useRouter();
    useOnMount(() => {
        const show = isState(state) ? state : "off";
        const page = show === "bank" ? "/settings/integrations/bank" : "/settings/integrations/wallet";
        void Effect.runPromise(stage(db, show).pipe(Effect.andThen(Effect.sync(() => router.replace(page)))));
    });
    return null;
}
