import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

const Tab = Schema.Literals(["open", "archived"]);

export type AccountsTab = typeof Tab.Type;

const Search = Schema.Struct({
    tab: Schema.optional(
        Schema.UndefinedOr(Tab).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(undefined))))
    ),
});

/** `?tab=`: Back restores the tab, and old or malformed values fall back to open. */
export const accountsSearch = Schema.toStandardSchemaV1(Search);

export type AccountsSearch = typeof Search.Type;
