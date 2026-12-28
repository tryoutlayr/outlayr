/// <reference types="vite/client" />

/** Opt-in (RUN_LIVE_MODEL_TESTS=1 and a provider key): spends tokens. Real layouts, invented values. */

import { liveModel } from "@outlayr/ai/testing";
import { route } from "@outlayr/model-router/route";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "vite-plus/test";

import { openEmail, readEmail } from "./emailReader";
import { EMAILS } from "./emailReader.fixtures";

const model = await liveModel(route({ feature: "email_read" }));

// Banks go by several names, so a bank only has to be recognizable.
const bankWord = (bank: string) => new RegExp(bank.split(" ").at(-1)?.replace("é", "[eé]") ?? "", "iu");

describe.skipIf(model === undefined).concurrent("emailReader against the live model", { timeout: 30_000 }, () => {
    it.each(Object.entries(EMAILS))("reads %s", async (_name, { expected, raw }) => {
        if (model === undefined) {
            throw new Error("no live model");
        }
        const email = await Effect.runPromise(openEmail(raw));
        if (email === null) {
            throw new Error("the message did not parse");
        }
        const account = (side: typeof expected.from) =>
            side && { ...side, bank: side.bank && expect.stringMatching(bankWord(side.bank)) };

        await expect(Effect.runPromise(readEmail(model, email))).resolves.toStrictEqual({
            read: { ...expected, from: account(expected.from), to: account(expected.to) },
            status: "ok",
        });
    });
});
