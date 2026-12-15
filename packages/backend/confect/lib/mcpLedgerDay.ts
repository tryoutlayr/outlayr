import { callToolResult } from "@convex-dev/mcp";
import type { ToolDefinition } from "@convex-dev/mcp";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { internal } from "../../convex/_generated/api";

interface LedgerDay {
    timeZone: string | null;
    today: string;
    utcOffset: string;
}

export const ledgerDayLine = ({ timeZone, today, utcOffset }: LedgerDay) =>
    timeZone === null
        ? `Today is ${today} at UTC${utcOffset}, the offset of the newest entry, since the ledger has no time zone yet. Dates are days at that offset.`
        : `Today is ${today} in ${timeZone} (UTC${utcOffset}), the ledger's time zone. Dates are days in that zone.`;

const asRecord = Schema.decodeUnknownOption(Schema.Record(Schema.String, Schema.Unknown));

// A model has no clock of its own, so a tool that reads or takes days says which day it is and where.
export function statesLedgerDay({ returns, ...definition }: ToolDefinition): ToolDefinition {
    // A shaped result is checked against `returns` as structured content, which MCP keeps to objects.
    const structured = returns !== undefined && returns.kind !== "array";
    return {
        ...definition,
        ...(structured && { returns }),
        handler: async (ctx, args, user) => {
            // Best effort: a write that committed must not read as failed because the date line could not be read.
            const day = ctx.runQuery(internal.mcpLedger.ledgerDay, { user }).catch(() => null);
            const result = await definition.handler(ctx, args, user);
            const line = await day;
            return callToolResult({
                content: [
                    {
                        text: JSON.stringify(result ?? null, null, 2),
                        type: "text",
                    },
                    ...(line === null ? [] : [{ text: ledgerDayLine(line), type: "text" as const }]),
                ],
                ...(structured && { structuredContent: Option.getOrUndefined(asRecord(result)) }),
            });
        },
    };
}
