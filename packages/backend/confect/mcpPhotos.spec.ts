import { FunctionSpec, GroupSpec } from "@confect/core";
import * as Schema from "effect/Schema";

import { Id } from "./_generated/id";
import { McpUser } from "./mcpLedger";

const PhotoReservation = Schema.Union([
    Schema.Struct({ key: Schema.String, kind: Schema.Literal("reserved") }),
    Schema.Struct({ key: Schema.String, kind: Schema.Literal("stored") }),
    Schema.Struct({ kind: Schema.Literal("refused"), message: Schema.String, status: Schema.Number }),
]);

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalMutation({
            name: "createLink",
            args: () => ({ hash: Schema.String, user: McpUser }),
            returns: () => Schema.Struct({ expiresAt: Schema.Number }),
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "openLink",
            // `now` is an argument so a cached answer cannot outlive the link.
            args: () => ({ hash: Schema.String, now: Schema.Number }),
            returns: () => Schema.NullOr(Schema.Struct({ linkId: Id("mcpPhotoLinks"), userId: Schema.String })),
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "reserve",
            args: () => ({
                bytes: Schema.Number,
                digest: Schema.String,
                extension: Schema.Literals(["jpg", "png"]),
                linkId: Schema.optional(Id("mcpPhotoLinks")),
                userId: Schema.String,
            }),
            returns: () => PhotoReservation,
        })
    );
