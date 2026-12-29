import { decimalsFor } from "@outlayr/money/currency";
import { roundMoney } from "@outlayr/money/round";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { FunctionImpl } from "./_generated/server";
import { DatabaseReader, DatabaseWriter } from "./_generated/services";
import accountsTable from "./_generated/tables/accounts";
import mcpCreateRequestsTable from "./_generated/tables/mcpCreateRequests";
import { createId, handleErrors, managementError, requirePro } from "./lib/mcpManagement";
import { isoTimestamp } from "./lib/mcpTimestamp";
import { seqCounter } from "./lib/syncGuards";
import { keyedLocalId, MCP_DEVICE_ID } from "./mcpEntries";
import { accountBalancesOf } from "./mcpLedger.impl";
import spec from "./mcpManagement.spec";

const REQUEST = "account-check";

export const markAccountChecked = FunctionImpl.make(spec, "markAccountChecked", (args) =>
    Effect.gen(function* run() {
        const {
            accountId,
            idempotencyKey,
            user: { userId },
        } = args;
        yield* requirePro(userId);
        const { accounts } = yield* accountBalancesOf(userId);
        const account = accounts.find((item) => item.id === accountId);
        if (!account) {
            return yield* managementError("Account not found. Restore an archived account before checking it.");
        }
        if (account.kind === "person") {
            return yield* managementError("Person accounts cannot be checked here.");
        }
        if (!Number.isFinite(args.balance)) {
            return yield* managementError("Use a finite balance.");
        }
        const { currency } = account;
        const balance = roundMoney(args.balance, decimalsFor(currency));
        const view = {
            accountId,
            balanceAtCheck: account.balanceAtCheck,
            checked: true,
            checkedAt: account.checkedAt,
            currency,
            difference: 0,
            exact: account.exactInOwnCurrency,
            ledgerBalance: account.balance,
            version: account.version,
        };
        const claim = createId(userId, REQUEST, idempotencyKey, [accountId, balance]);
        const reader = yield* DatabaseReader;
        const requestId = yield* keyedLocalId(userId, `${REQUEST}:${idempotencyKey}`);
        const request = yield* reader
            .table(mcpCreateRequestsTable)
            .get("by_userId_and_localId", userId, requestId)
            .pipe(Effect.catchTags({ GetByIndexFailure: () => Effect.succeed(null) }));
        // Before the comparison: money may have moved since the check this retry repeats.
        if (request !== null && account.checkedAt !== null) {
            yield* claim;
            return view;
        }
        const difference = roundMoney(balance - account.balance, decimalsFor(currency));
        // The key stays free, so the same request can succeed once the ledger is corrected.
        if (difference !== 0) {
            return { ...view, checked: false, difference };
        }
        yield* claim;
        const row = yield* reader.table(accountsTable).get("by_user_and_localId", userId, accountId);
        const now = yield* Clock.currentTimeMillis;
        const counter = yield* seqCounter(userId);
        const writer = yield* DatabaseWriter;
        yield* writer.table(accountsTable).patch(row._id, {
            checkedAt: now,
            deviceId: MCP_DEVICE_ID,
            seq: counter.nextSeq,
            updatedAt: Math.max(now, row.updatedAt + 1),
        });
        yield* counter.advanceTo(counter.nextSeq + 1);
        return {
            ...view,
            balanceAtCheck: account.balance,
            checkedAt: isoTimestamp(now),
            version: counter.nextSeq,
        };
    }).pipe(handleErrors, Effect.orDie)
);
