import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import type { settled, work } from "./bankEmail";
import type { registerAddress, removeAddress } from "./bankEmailAddress";
import { ForwardingRequest } from "./tables/bankEmailAddresses";
import { MessageStatus } from "./tables/bankEmailMessages";
import { SenderStatus } from "./tables/bankEmailSenders";

export const MAX_RECENT = 30;
export const MAX_SENDERS = 100;

/** `proEnded` and `consent` clear by themselves once Pro is back or `turnOn` accepts the current consent. */
const PauseReason = Schema.Literals(["user", "proEnded", "consent"]);

export const BankEmailSetup = Schema.Union([
    // `unavailable`: outside the beta, or this server is not set up for it. `off`: Pro, with no address yet.
    // `creating` becomes one of the others within half a minute. After `full` or `late`, `turnOn` tries again.
    Schema.Struct({ kind: Schema.Literals(["unavailable", "notPro", "off", "creating", "full", "late"]) }),
    Schema.Struct({
        address: Schema.String,
        createdAt: Schema.Number,
        firstEmailAt: Schema.NullOr(Schema.Number),
        /** Google's confirmation, for one hour. A null code or link is one the email did not carry. */
        forwarding: Schema.NullOr(Schema.Struct({ ...ForwardingRequest.fields, expiresAt: Schema.Number })),
        /** When Google's confirmation last arrived. It outlives the code. */
        forwardingAt: Schema.NullOr(Schema.Number),
        kind: Schema.Literal("on"),
        overLimitAt: Schema.NullOr(Schema.Number),
        paused: Schema.NullOr(PauseReason),
    }),
]);

// The address itself only ever comes from `setup`, once it takes mail.
const TurnedOn = Schema.Struct({
    kind: Schema.Literals(["on", "creating", "unavailable", "notPro", "needsConsent", "tooMany"]),
});

const Replaced = Schema.Struct({
    kind: Schema.Literals(["creating", "unavailable", "notPro", "off", "tooMany"]),
});

export const Accepted = Schema.Literals(["accepted", "unknown", "busy"]);

export default GroupSpec.make()
    .addFunction(FunctionSpec.publicQuery({ args: () => ({}), name: "setup", returns: () => BankEmailSetup }))
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({}),
            name: "recent",
            returns: () =>
                Schema.Array(
                    Schema.Struct({
                        entryId: Schema.NullOr(Schema.String),
                        id: Id("bankEmailMessages"),
                        receivedAt: Schema.Number,
                        sender: Schema.NullOr(Schema.String),
                        status: MessageStatus,
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.publicQuery({
            args: () => ({}),
            name: "senders",
            returns: () =>
                Schema.Array(
                    Schema.Struct({
                        firstSeenAt: Schema.Number,
                        id: Id("bankEmailSenders"),
                        sender: Schema.String,
                        status: SenderStatus,
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ aiConsent: Schema.optional(Schema.Number) }),
            name: "turnOn",
            returns: () => TurnedOn,
        })
    )
    .addFunction(FunctionSpec.publicMutation({ args: () => ({}), name: "replaceAddress", returns: () => Replaced }))
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ paused: Schema.Boolean }),
            name: "setPaused",
            returns: () => Schema.Struct({ kind: Schema.Literals(["saved", "off"]) }),
        })
    )
    .addFunction(
        /** Emails stay unread on every device until `turnOn` brings the current consent. */
        FunctionSpec.publicMutation({
            args: () => ({}),
            name: "withdrawConsent",
            returns: () => Schema.Struct({ kind: Schema.Literals(["saved", "off"]) }),
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ forget: Schema.Boolean }),
            name: "turnOff",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.publicMutation({
            args: () => ({ decision: Schema.Literals(["allow", "block"]), senderId: Id("bankEmailSenders") }),
            name: "decideSender",
            returns: () => Schema.Struct({ kind: Schema.Literals(["saved", "notFound"]) }),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                code: Schema.String,
                forwarding: Schema.optional(ForwardingRequest),
                key: Schema.String,
                /** Present only when the sender passed the check. */
                raw: Schema.optional(Schema.instanceOf(ArrayBuffer)),
                sender: Schema.NullOr(Schema.String),
            }),
            name: "accept",
            returns: () => Accepted,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ messageId: Id("bankEmailMessages") }),
            name: "job",
            returns: () =>
                Schema.NullOr(
                    Schema.Struct({
                        /** The bank behind the sender, or null when the user forwarded the email by hand. */
                        bank: Schema.NullOr(Schema.String),
                        key: Schema.String,
                        raw: Schema.instanceOf(ArrayBuffer),
                        receivedAt: Schema.Number,
                        userId: Schema.String,
                    })
                ),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ messageId: Id("bankEmailMessages") }),
            name: "stillWanted",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                entryId: Schema.NullOr(Schema.String),
                messageId: Id("bankEmailMessages"),
                status: Schema.Literals(["filed", "matched", "held", "noEntry", "dropped", "failed"]),
            }),
            name: "finish",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ messageId: Id("bankEmailMessages") }),
            name: "expire",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ userId: Schema.String }),
            name: "advance",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ addressId: Id("bankEmailAddresses"), expiresAt: Schema.Number }),
            name: "expireForwarding",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ before: Schema.Number, userId: Schema.String }),
            name: "forget",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ addressId: Id("bankEmailAddresses"), code: Schema.String }),
            name: "wantsAddress",
            returns: () => Schema.Boolean,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({
                addressId: Id("bankEmailAddresses"),
                code: Schema.String,
                result: Schema.Struct({
                    kind: Schema.Literals(["full", "ready"]),
                    limit: Schema.Number,
                    used: Schema.Number,
                }),
            }),
            name: "registered",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ addressId: Id("bankEmailAddresses"), code: Schema.String }),
            name: "markLate",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ removalId: Id("bankEmailRemovals") }),
            name: "retryRemoval",
            returns: () => Schema.Null,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            args: () => ({ removalId: Id("bankEmailRemovals") }),
            name: "removalCode",
            returns: () => Schema.NullOr(Schema.String),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            args: () => ({ removalId: Id("bankEmailRemovals") }),
            name: "removed",
            returns: () => Schema.Null,
        })
    )
    .addFunction(FunctionSpec.convexInternalAction<typeof registerAddress>()("registerAddress"))
    .addFunction(FunctionSpec.convexInternalAction<typeof removeAddress>()("removeAddress"))
    .addFunction(FunctionSpec.convexInternalAction<typeof work>()("work"))
    .addFunction(FunctionSpec.convexInternalMutation<typeof settled>()("settled"));
