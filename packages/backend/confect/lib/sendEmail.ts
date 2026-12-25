import * as Console from "effect/Console";
import * as Effect from "effect/Effect";

import { MutationRunner } from "../_generated/services";
import emailOutboxSpec from "../emailOutbox.spec";
import { EmailError } from "./email";
import type { Email } from "./email";
import { emailSetup } from "./emailSetup";
import { refsTo } from "./refsTo";

const refs = refsTo({ emailOutbox: emailOutboxSpec });

export const sendEmail = Effect.fn("Email.send")(function* sendEmail(to: string, email: Email) {
    const setup = yield* emailSetup;
    if (setup.provider === "log") {
        yield* Console.log(`[mail] to ${to}: ${email.subject}\n\n${email.text}`);
        return null;
    }
    if (setup.provider === "unconfigured") {
        return yield* new EmailError({ provider: setup.requested, reason: "unconfigured" });
    }
    const { runMutation } = yield* MutationRunner;
    return yield* runMutation(refs.internal.emailOutbox.enqueue, { ...email, to }).pipe(Effect.orDie);
});
