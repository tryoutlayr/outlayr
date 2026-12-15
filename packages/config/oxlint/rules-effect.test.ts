import { describe, expect, it } from "vite-plus/test";

import { lint } from "./test-harness";

const messages = (diagnostics: { message: string }[]) => diagnostics.map(({ message }) => message);
const MESSAGE =
    'Use Effect.fn("Module.operation") for reusable Effect functions. Reserve Effect.fnUntraced for documented hot paths or an existing span; keep Effect.gen for inline programs.';

describe("prefer-effect-fn", () => {
    const effectFn = (source: string) => lint("prefer-effect-fn", "packages/money/src/rates.ts", source);

    it("reports a reusable arrow that only returns Effect.gen", () => {
        const source = `import { Effect } from "effect";
export const load = () => Effect.gen(function* () {
    return 1;
});
`;
        expect(messages(effectFn(source))).toStrictEqual([MESSAGE]);
    });
});

describe("prefer-catch-tags", () => {
    const catchTags = (source: string) => lint("prefer-catch-tags", "packages/money/src/rates.ts", source);

    it("reports a catchTag import", () => {
        expect(
            messages(catchTags('import { catchTag } from "effect/Effect";\nexport const handler = catchTag;\n'))
        ).toStrictEqual(["Catch known tags with `Effect.catchTags({ Tag: handler })`, even for one tag."]);
    });
});

describe("no-inline-schema-compile", () => {
    const schema = (source: string) => lint("no-inline-schema-compile", "packages/money/src/person.ts", source);

    it("reports a decoder compiled inside a function", () => {
        const source = `import * as Schema from "effect/Schema";
const Person = Schema.Struct({ name: Schema.String });
export function parse(input) {
    return Schema.decodeUnknownSync(Person)(input);
}
`;
        expect(messages(schema(source))).toStrictEqual([
            "Hoist Schema.decodeUnknownSync(...) to module scope: the compiled function is rebuilt on every call. Move it to a module-level const.",
        ]);
    });
});

describe("prefer-schema-tagged-error", () => {
    const errors = (source: string) => lint("prefer-schema-tagged-error", "packages/money/src/rates.ts", source);
    const reported = (base: string) =>
        `Extend \`Schema.TaggedError<X>()("X", {...})\`, not \`${base}\`: it stays \`instanceof Error\`, carries a \`_tag\` for \`Effect.catchTags\`, and can be a typed error on a Confect function.`;

    it("reports Data errors and a plain Error subclass, not Schema.TaggedError", () => {
        const source = `import * as Data from "effect/Data";
import * as Schema from "effect/Schema";
export class RateError extends Data.TaggedError("RateError")<{ readonly code: string }> {}
export const Missing = class extends Error {};
export class StaleError extends Data.Error<{ readonly at: number }> {}
export class FeedError extends Schema.TaggedError<FeedError>()("FeedError", {}) {}
`;
        expect(messages(errors(source))).toStrictEqual([
            reported('Data.TaggedError("RateError")'),
            reported("Error"),
            reported("Data.Error"),
        ]);
    });

    it("follows renamed imports of Data and its errors, not a local Data", () => {
        const source = `import { Data as D } from "effect";
import { Error as DataError, TaggedError as Tagged } from "effect/Data";
export class RateError extends Tagged("RateError") {}
export class StaleError extends DataError {}
export class FeedError extends D.TaggedError("FeedError") {}
export const local = () => {
    const Data = { TaggedError: (tag: string) => class { readonly tag = tag; } };
    return class extends Data.TaggedError("Local") {};
};
`;
        expect(messages(errors(source))).toStrictEqual([
            reported('Tagged("RateError")'),
            reported("DataError"),
            reported('D.TaggedError("FeedError")'),
        ]);
    });
});

describe("no-effect-run-in-effect", () => {
    const run = (source: string) => lint("no-effect-run-in-effect", "apps/native/src/lib/reminders.ts", source);

    it("reports a runner inside an Effect.fn body, even in a nested callback", () => {
        const source = `import * as Effect from "effect/Effect";
export const sync = Effect.fn("Reminders.sync")(function* sync(load) {
    const rows = Effect.runSync(load);
    yield* Effect.forEach(rows, (row) => Effect.sync(() => Effect.runFork(row)));
});
`;
        expect(run(source).map(({ message }) => message.split(" ")[0])).toStrictEqual([
            "Effect.runSync",
            "Effect.runFork",
        ]);
    });

    it("reports a runner inside an Effect.fn arrow body", () => {
        const source = `import * as Effect from "effect/Effect";
export const read = Effect.fn("Storage.read")((key) => Effect.sync(() => Effect.runSync(Effect.succeed(key))));
`;
        expect(run(source)).toHaveLength(1);
    });

    it("reports a runner inside Effect.gen", () => {
        const source = `import * as Effect from "effect/Effect";
export const load = Effect.gen(function* () {
    return yield* Effect.promise(() => Effect.runPromise(Effect.succeed(1)));
});
`;
        expect(run(source)).toHaveLength(1);
    });

    it("allows an edge runner and a runner built from the caller's context", () => {
        const source = `import * as Effect from "effect/Effect";
const read = Effect.gen(function* () {
    const run = Effect.runPromiseExitWith(yield* Effect.context());
    return run;
});
export const onPress = () => Effect.runFork(read);
`;
        expect(run(source)).toStrictEqual([]);
    });
});

describe("no-parallel-literal-union", () => {
    const parallel = (source: string) => lint("no-parallel-literal-union", "packages/money/src/scope.ts", source);

    it("reports a union that repeats a Schema.Literals in the same file, in any order", () => {
        const source = `import * as Schema from "effect/Schema";
export const Scope = Schema.Literals(["all", "entries"]);
export type EraseScope = "entries" | "all";
export const Kind = Schema.Literals(["in", "out"] as const);
export type Direction = "out" | "in";
`;
        expect(messages(parallel(source))).toStrictEqual([
            '`EraseScope` repeats the members of `Schema.Literals(["all", "entries"])`, so the two can drift apart. Derive it with `typeof X.Type` from that schema.',
            '`Direction` repeats the members of `Schema.Literals(["in", "out"] as const)`, so the two can drift apart. Derive it with `typeof X.Type` from that schema.',
        ]);
    });

    it("allows a derived type and a union with other members", () => {
        const source = `import * as Schema from "effect/Schema";
export const Scope = Schema.Literals(["all", "entries"]);
export type EraseScope = typeof Scope.Type;
export type Wider = "all" | "entries" | "photos";
`;
        expect(parallel(source)).toStrictEqual([]);
    });
});
