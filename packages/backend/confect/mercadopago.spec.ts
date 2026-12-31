import { Cursor, FunctionSpec, GroupSpec } from "@confect/core";
import { AccountLabel } from "@outlayr/banking/mercadopago/api";
import { PaymentCursor } from "@outlayr/banking/mercadopago/cursor";
import { MovementKind } from "@outlayr/banking/mercadopago/transform";
import { BankTransaction, LinkPlatform } from "@outlayr/banking/provider";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import { LinkStatus } from "./tables/mercadopagoLinks";

const RecentEntry = Schema.Struct({
    amount: Schema.Number,
    currency: Schema.String,
    date: Schema.Number,
    // The ledger entry's own id, so a tap can open it.
    id: Schema.String,
    income: Schema.Boolean,
    kind: MovementKind,
    name: Schema.String,
});

const LinkView = Schema.Struct({
    account: Schema.NullOr(AccountLabel),
    imported: Schema.Number,
    recent: Schema.Array(RecentEntry),
    status: LinkStatus,
    syncedAt: Schema.NullOr(Schema.Number),
});

const LinkState = Schema.Struct({
    // Whether the person's plan includes it.
    allowed: Schema.Boolean,
    // Whether this server is set up for it. A link made before can still be shown and disconnected.
    available: Schema.Boolean,
    link: Schema.NullOr(LinkView),
});

const Direction = Schema.Literals(["paid", "received"]);

const SyncClaim = Schema.Struct({
    accountId: Schema.String,
    expiresAt: Schema.Number,
    grant: Schema.String,
    lease: Schema.String,
    ownerId: Schema.String,
    paid: PaymentCursor,
    received: PaymentCursor,
});

const SyncOutcome = Schema.Union([
    Schema.Struct({ kind: Schema.Literal("done") }),
    // More pages than one run reads, so the next one starts right away.
    Schema.Struct({ kind: Schema.Literal("more") }),
    // The person's ledger has no categories to file into yet.
    Schema.Struct({ kind: Schema.Literal("waiting") }),
    // The access ended or the link is gone; whoever found out already recorded it.
    Schema.Struct({ kind: Schema.Literal("stopped") }),
    Schema.Struct({ kind: Schema.Literal("failed"), retryAfterMs: Schema.Number }),
]);

const LinkRef = { linkId: Id("mercadopagoLinks") };
const Leased = { ...LinkRef, lease: Schema.String };

export default GroupSpec.make()
    .addFunction(FunctionSpec.publicQuery({ args: () => ({}), name: "state", returns: () => Schema.NullOr(LinkState) }))
    .addFunction(
        FunctionSpec.publicAction({
            args: () => ({ platform: LinkPlatform }),
            name: "startLink",
            returns: () => Schema.Struct({ url: Schema.String }),
        })
    )
    .addFunction(
        FunctionSpec.publicAction({
            args: () => ({ code: Schema.String, state: Schema.String }),
            name: "finishLink",
            returns: () => Schema.Null,
        })
    )
    // False when there was nothing to disconnect.
    .addFunction(FunctionSpec.publicMutation({ args: () => ({}), name: "disconnect", returns: () => Schema.Boolean }))
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                platform: LinkPlatform,
                stateHash: Schema.String,
                userId: Schema.String,
                verifier: Schema.String,
            }),
            name: "saveSignIn",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ stateHash: Schema.String }),
            name: "startedOn",
            returns: () => Schema.NullOr(LinkPlatform),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ stateHash: Schema.String, userId: Schema.String }),
            name: "takeSignIn",
            // The sealed verifier, once.
            returns: () =>
                Schema.NullOr(Schema.Struct({ signInId: Id("mercadopagoSignIns"), verifier: Schema.String })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                account: Schema.NullOr(AccountLabel),
                expiresAt: Schema.Number,
                grant: Schema.String,
                ownerId: Schema.String,
                signInId: Id("mercadopagoSignIns"),
                userId: Schema.String,
            }),
            name: "saveLink",
            returns: () => Schema.Literals(["saved", "deleting", "otherAccount", "withdrawn"]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => LinkRef,
            name: "claimSync",
            returns: () => Schema.NullOr(SyncClaim),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...LinkRef, expiresAt: Schema.Number, from: Schema.String, to: Schema.String }),
            name: "saveGrant",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...LinkRef, grant: Schema.String }),
            name: "needReconnect",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                ...Leased,
                // Null for every part of a page but its last.
                cursor: Schema.NullOr(PaymentCursor),
                direction: Direction,
                movements: Schema.Array(Schema.Struct({ kind: MovementKind, tx: BankTransaction })),
            }),
            name: "fileMovements",
            returns: () => Schema.Literals(["filed", "stopped", "waiting"]),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ ...Leased, outcome: SyncOutcome }),
            name: "finishSync",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalAction({
            args: () => LinkRef,
            name: "sync",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => ({}), name: "dispatch", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ cursor: Schema.NullOr(Cursor.Cursor) }),
            name: "lapsed",
            returns: () =>
                Schema.Struct({
                    cursor: Schema.NullOr(Cursor.Cursor),
                    links: Schema.Array(Schema.Struct({ ...LinkRef, userId: Schema.String })),
                }),
        })
    )
    .addFunction(FunctionSpec.internalMutation({ args: () => LinkRef, name: "dropLapsed", returns: () => Schema.Null }))
    .addFunction(
        FunctionSpec.internalAction({
            args: () => ({ cursor: Schema.NullOr(Cursor.Cursor) }),
            name: "sweep",
            returns: () => Schema.Null,
        })
    );
