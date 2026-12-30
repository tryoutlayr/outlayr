import * as Effect from "effect/Effect";

import { accountLedgerState, discardAccountLedger, replaceLocalFromAccount } from "@/data/adoption-engine-core";
import type { AdoptionEngine } from "@/data/ledger-adoption";
import type { PullFn, PushFn } from "@/data/sync-engine-core";
import type { Database } from "@/db/client";
import { syncTransport } from "@/lib/cloud-sync";
import { awaitAnyAccount, callsRunAs } from "@/lib/convex";

/**
 * Null resolves every adoption to `defer`: no row is touched and no marker is written, so reconciliation waits for
 * a launch that can reach Convex rather than being silently skipped.
 *
 * The session can change hands while a ledger is on its way. A call another account answers reads as signed out.
 */
export function adoptionEngine(db: Database | null, accountId: string | null): AdoptionEngine | null {
    const transport = syncTransport();
    if (db == null) {
        return null;
    }
    // The first answers can land just before the session's account is known here, so a full one waits for it.
    const own = <A>(answer: A) => awaitAnyAccount.pipe(Effect.map(() => (callsRunAs(accountId) ? answer : null)));
    const pull: PullFn = (args) =>
        transport.pull(args).pipe(Effect.flatMap((answer) => (answer === null ? Effect.succeed(null) : own(answer))));
    const push: PushFn = (args) =>
        Effect.suspend(() => (callsRunAs(accountId) ? transport.push(args) : Effect.succeed(null)));
    return {
        accountLedger: () => accountLedgerState(pull),
        discardAccountLedger: () => discardAccountLedger(db, { pull, push }),
        replaceFromAccount: (subject, replaceable) => replaceLocalFromAccount(db, pull, subject, replaceable),
    };
}
