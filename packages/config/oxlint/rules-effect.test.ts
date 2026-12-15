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
