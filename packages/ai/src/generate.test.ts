import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { expect, test } from "vite-plus/test";

import { closedJsonSchema, generateObject } from "./generate";
import { answers, fakeModel } from "./testing";

const openObjects = (node: unknown): number => {
    if (typeof node !== "object" || node === null) {
        return 0;
    }
    const own =
        "properties" in node && !("additionalProperties" in node && node.additionalProperties === false) ? 1 : 0;
    return own + Object.values(node).reduce<number>((total, child) => total + openObjects(child), 0);
};

test("closes every object, since Anthropic rejects structured output schemas that allow extra keys", () => {
    const Line = Schema.Struct({ amount: Schema.Finite, name: Schema.String }).annotate({ identifier: "Line" });
    const Receipt = Schema.Struct({
        debt: Schema.NullOr(Schema.Struct({ verb: Schema.Literals(["lent", "borrowed"]) })),
        lines: Schema.Array(Line),
        total: Schema.Finite,
    });

    const schema = closedJsonSchema(Receipt);

    expect(openObjects(schema)).toBe(0);
    expect(JSON.stringify(schema)).not.toContain("#/definitions/");
});

const Sale = Schema.Struct({ amount: Schema.Finite, merchant: Schema.String, tags: Schema.Array(Schema.String) });
const sale = { amount: 1234.56, merchant: 'Café "Centro"', tags: ["coffee", "breakfast"] };
const prompt = {
    messages: [{ content: "coffee", role: "user" as const }],
    system: "Extract",
    timeout: "5 seconds" as const,
};

test("only reports complete fields while a number, escaped name and array are streaming", async () => {
    const { adapter, model } = fakeModel([answers(sale)]);
    Object.assign(adapter, { supportsCombinedToolsAndSchema: () => true });
    const partials: Schema.JsonObject[] = [];
    const result = await Effect.runPromise(
        generateObject(model, Sale, {
            ...prompt,
            onPartial: (fields) => partials.push(fields),
        })
    );
    expect(partials).toStrictEqual([{ amount: sale.amount }, { amount: sale.amount, merchant: sale.merchant }]);
    expect(result).toStrictEqual(sale);
});

test("a provider with only a final object still validates it when streaming is requested", async () => {
    const { model } = fakeModel([answers(sale), answers({ ...sale, amount: "no" })]);
    const generate = () => generateObject(model, Sale, { ...prompt, onPartial: () => undefined });
    await expect(Effect.runPromise(generate())).resolves.toStrictEqual(sale);
    await expect(Effect.runPromise(Effect.flip(generate()))).resolves.toMatchObject({ reason: "invalidResponse" });
});
