import type { TransferInput } from "@outlayr/money/transfer-row";
import * as Effect from "effect/Effect";

import { openingForBalance } from "@/data/accounts";
import { AccountsError, accountsRepo } from "@/data/accounts-core";
import type { Account, AccountInput } from "@/data/accounts-core";
import { enterChange } from "@/data/ori-changes-core";
import type { OriChange } from "@/data/ori-changes-core";
import { transfersRepo } from "@/data/transfers-core";
import type { Database } from "@/db/client";
import { transaction } from "@/db/transaction";
import { freshEntries } from "@/lib/fresh-entries";
import { notifySaved } from "@/lib/notify";
import { posthog } from "@/lib/posthog";
import { appRuntime } from "@/lib/runtime";
import { rearmInstallmentReminders } from "@/state/surfaces-commands";

import { createRuntimeCommand, tapFailure } from "./atom-command";
import { logged } from "./entry-save";
import { sendOutcomesSoon } from "./ori-outcomes";

const accountsCommand = <W, A, E>(label: string, execute: (input: W) => Effect.Effect<A, E>) =>
    createRuntimeCommand(appRuntime, { execute, label: `accounts:${label}` });

export const updateAccountCommand = accountsCommand(
    "update",
    (input: { db: Database; id: string; patch: Partial<AccountInput> }) =>
        accountsRepo.update(input.db, input.id, input.patch)
);

interface AccountSave {
    balance: number;
    db: Database;
    draft: Omit<AccountInput, "initialBalance">;
    onFailure: (error: Error) => void;
    onSaved: (id: string) => void;
    target: { mode: "create" } | { id: string; initialBalance: number; mode: "edit"; reopenAt: Date | null };
}

export const saveAccountCommand = accountsCommand(
    "save",
    Effect.fn("Accounts.save")(function* saveAccount({ balance, db, draft, onFailure, onSaved, target }: AccountSave) {
        const savedId = yield* Effect.gen(function* write() {
            if (target.mode === "create") {
                return yield* accountsRepo.create(db, { ...draft, initialBalance: balance });
            }
            if (target.reopenAt === null) {
                yield* accountsRepo.update(db, target.id, { ...draft, initialBalance: target.initialBalance });
                return target.id;
            }
            const { reopenAt } = target;
            yield* transaction(
                db,
                Effect.gen(function* reopen() {
                    const initialBalance = yield* openingForBalance(db, target.id, balance, draft.currency, reopenAt);
                    yield* accountsRepo.update(db, target.id, { ...draft, initialBalance });
                }),
                (cause) => new AccountsError({ cause, operation: "update" })
            );
            return target.id;
        }).pipe(tapFailure(onFailure));
        yield* Effect.sync(() => onSaved(savedId)).pipe(tapFailure(onFailure));
    })
);

interface AccountCreate {
    balance: number;
    db: Database;
    draft: Omit<AccountInput, "initialBalance">;
}

/** Returns the new id: the voice review files its entry against the account in the same tap. */
export const createAccountCommand = accountsCommand("create", ({ balance, db, draft }: AccountCreate) =>
    accountsRepo.create(db, { ...draft, initialBalance: balance })
);

interface TransferSave {
    /** The change of an Ori chat this saves, which is then never entered twice. */
    change?: OriChange;
    db: Database;
    id: string | null;
    input: TransferInput;
    notice?: Parameters<typeof notifySaved>[0];
    source: "form" | "voice";
}

export const saveTransferCommand = accountsCommand(
    "save-transfer",
    Effect.fn("Accounts.saveTransfer")(function* saveTransfer({ change, db, id, input, notice, source }: TransferSave) {
        const mode = id == null ? "create" : "edit";
        const { already, id: savedId } =
            id == null
                ? yield* enterChange(db, change, transfersRepo.create(db, input))
                : yield* transfersRepo.update(db, id, input).pipe(Effect.as({ already: false, id }));
        if (change !== undefined) {
            yield* sendOutcomesSoon(db);
        }
        if (already) {
            return { already, id: savedId };
        }
        yield* logged("Failed to finish the transfer save")(
            Effect.sync(() => {
                if (mode === "create") {
                    freshEntries.mark(savedId, input.date);
                    if (notice) {
                        notifySaved(notice);
                    }
                }
                posthog?.capture("transfer_saved", {
                    cross_currency: input.fromCurrency !== input.toCurrency,
                    has_fee: Object.values(input.fees ?? {}).some((fee) => fee.amount > 0),
                    mode,
                    source,
                });
            })
        );
        return { already, id: savedId };
    })
);

interface BalanceCheck {
    account: Pick<Account, "currency" | "id">;
    /** Only a bank match passes this: the adjustment belongs to the snapshot it explains, not to today. */
    adjustmentAt?: Date;
    db: Database;
    difference: number;
    note: string;
}

export const checkBalanceCommand = accountsCommand(
    "check-balance",
    ({ account, adjustmentAt, db, difference, note }: BalanceCheck) =>
        accountsRepo.markChecked(
            db,
            account,
            new Date(),
            difference === 0 ? undefined : { amount: difference, date: adjustmentAt, note }
        )
);

export const setAccountArchivedCommand = accountsCommand(
    "set-archived",
    ({ archived, db, id }: { archived: boolean; db: Database; id: string }) =>
        (archived ? accountsRepo.archive(db, id) : accountsRepo.restore(db, id)).pipe(
            Effect.tap(() => Effect.sync(() => rearmInstallmentReminders(db)))
        )
);

export const reorderAccountsCommand = accountsCommand("reorder", (input: { db: Database; orderedIds: string[] }) =>
    accountsRepo.reorder(input.db, input.orderedIds)
);
