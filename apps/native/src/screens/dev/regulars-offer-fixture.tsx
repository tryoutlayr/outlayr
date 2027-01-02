import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import { useRouter } from "expo-router";

import { useDatabase } from "@/contexts/local-data-context";
import { useAccounts } from "@/data/accounts";
import { accountsRepo } from "@/data/accounts-core";
import { Meta } from "@/data/app-meta-core";
import { transactionsRepo } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import { categories } from "@/db/schema";
import { addLocalDays } from "@/domain/local-day";
import { FREE_ACCOUNTS, freeLimitUsage } from "@/domain/pro-limits";
import { REGULAR_ENTRIES } from "@/domain/regulars-offer";
import { useOnMount } from "@/lib/lifecycle";

const NAMES = ["Main St Market", "Corner Coffee", "City Pharmacy", "Gas station", "Bakery"];
const ACCOUNTS = ["Cash", "Checking", "Savings", "Travel"];

// Two today and the rest over the last days, too few days for the first-week card.
const regularEntries = (now: number, categoryIds: readonly string[]) =>
    Array.from({ length: REGULAR_ENTRIES }, (_, index) => ({
        amount: 4.5 + index * 3,
        categoryId: categoryIds[index % categoryIds.length] ?? null,
        currency: "USD",
        date: new Date(index < 2 ? now - index * 60_000 : addLocalDays(now, -1 - (index % 4))),
        details: null,
        income: false,
        note: NAMES[index % NAMES.length] ?? "",
    }));

const seedRegular = Effect.fn("RegularsOfferFixture.seed")(function* seedRegular(
    db: Database,
    used: number,
    now: number
) {
    const picks = db.select({ id: categories.id }).from(categories).where(eq(categories.income, false)).all();
    for (const name of ACCOUNTS.slice(0, Math.max(0, FREE_ACCOUNTS - used))) {
        yield* accountsRepo.create(db, { currency: "USD", name });
    }
    for (const entry of regularEntries(
        now,
        picks.map(({ id }) => id)
    )) {
        yield* transactionsRepo.create(db, entry, { writtenAt: entry.date });
    }
    yield* Meta.remove(db, ["autologNudge", "autologUsage", "regularsOfferDismissed"]);
    yield* Meta.set(db, "newYearBannerClosedAt", now);
});

/** A free regular at the accounts cap. The Log settles the offer as it opens, so it shows after a relaunch. */
export function RegularsOfferFixture() {
    const db = useDatabase();
    const router = useRouter();
    const used = freeLimitUsage(useAccounts(db)).accounts;
    useOnMount(() => {
        void Effect.runPromise(
            seedRegular(db, used, Date.now()).pipe(Effect.andThen(Effect.sync(() => router.replace("/"))))
        );
    });
    return null;
}
