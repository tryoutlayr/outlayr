import { useAtomValue } from "@effect/atom-react/Hooks";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as AsyncResult from "effect/reactivity/AsyncResult";
import * as Atom from "effect/reactivity/Atom";
import { use } from "react";

import { AmountsHiddenContext } from "@/components/amount-text";
import { getLastUsedAccount } from "@/data/accounts-core";
import { lastLoggedEntry } from "@/data/transactions-core";
import type { Database } from "@/db/client";
import type { LastEntry } from "@/domain/reminder";
import { useTranslation } from "@/i18n/context";

const HINT_MERCHANT_MAX = 24;

const voiceHintSeedAtom = Atom.family((db: Database) =>
    Atom.make(
        DateTime.nowAsDate.pipe(
            Effect.flatMap((now) => lastLoggedEntry(db, now)),
            Effect.catchTags({ TransactionsError: () => Effect.succeed(null) }),
            Effect.catchDefect(() => Effect.succeed(null)),
            Effect.map((last: LastEntry | null) => ({ account: getLastUsedAccount(db)?.name ?? null, last }))
        )
    ).pipe(Atom.withLabel("voice:hint-seed"))
);

/** One of each thing she can do: write down, answer, change, set up and explain. */
export function useOriExamples(db: Database): readonly string[] {
    const t = useTranslation();
    const amountsHidden = use(AmountsHiddenContext);
    const seedResult = useAtomValue(voiceHintSeedAtom(db));

    let expense = t("voice.hint.fallback");
    if (AsyncResult.isSuccess(seedResult)) {
        const seed = seedResult.value;
        const merchant = seed.last?.note.trim() ?? "";
        const usable =
            !amountsHidden &&
            seed.last !== null &&
            !seed.last.income &&
            merchant.length > 0 &&
            merchant.length <= HINT_MERCHANT_MAX;
        if (usable && seed.last) {
            const amount = String(Math.max(1, Math.round(seed.last.amount)));
            expense = seed.account
                ? t("voice.hint.exampleAccount", { account: seed.account, amount, merchant })
                : t("voice.hint.example", { amount, merchant });
        }
    }
    const spent = AsyncResult.isSuccess(seedResult) && seedResult.value.last?.income === false;
    return [
        expense,
        t("guide.example.question"),
        // With nothing written down yet there is nothing to change.
        ...(spent ? [t("guide.example.change")] : []),
        t("guide.example.account"),
        t("guide.example.guide"),
    ];
}
