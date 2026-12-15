import * as Schema from "effect/Schema";

export class PendingPickError extends Schema.TaggedError<PendingPickError>()("PendingPickError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "The pending photo pick could not be read";
    }
}
