import * as Schema from "effect/Schema";

export class FilePreviewError extends Schema.TaggedError<FilePreviewError>()("FilePreviewError", {
    cause: Schema.Defect(),
}) {
    override get message(): string {
        return "The attachment could not be opened";
    }
}
