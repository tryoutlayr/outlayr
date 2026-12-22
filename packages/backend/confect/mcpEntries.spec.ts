import { FunctionSpec, GroupSpec } from "@confect/core";

import { DeleteEntryInput, DeletedEntry, LogEntryInput, LoggedEntry, Tags, UpdateEntryInput } from "./mcpEntries";
import {
    ImportTransactionsInput,
    ImportTransactionsResult,
    PreviewImportInput,
    PreviewImportResult,
} from "./mcpImport";
import { McpUser } from "./mcpLedger";

export default GroupSpec.make()
    .addFunction(
        FunctionSpec.internalMutation({
            name: "logEntry",
            args: () => ({ ...LogEntryInput, user: McpUser }),
            returns: () => LoggedEntry,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "previewImport",
            args: () => ({ ...PreviewImportInput, user: McpUser }),
            returns: () => PreviewImportResult,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "importEntries",
            args: () => ({ ...ImportTransactionsInput, user: McpUser }),
            returns: () => ImportTransactionsResult,
        })
    )
    .addFunction(
        FunctionSpec.internalQuery({
            name: "listTags",
            args: () => ({ user: McpUser }),
            returns: () => Tags,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "updateEntry",
            args: () => ({ ...UpdateEntryInput, user: McpUser }),
            returns: () => LoggedEntry,
        })
    )
    .addFunction(
        FunctionSpec.internalMutation({
            name: "deleteEntry",
            args: () => ({ ...DeleteEntryInput, user: McpUser }),
            returns: () => DeletedEntry,
        })
    );
