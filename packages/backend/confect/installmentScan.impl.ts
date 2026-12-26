import { route } from "@outlayr/model-router/route";
import type { UserIdentity } from "convex/server";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";

import { FunctionImpl, GroupImpl } from "./_generated/server";
import { ActionCtx } from "./_generated/services";
import { failure, readInstallmentPlan } from "./installmentScan";
import spec, { InstallmentScanInput } from "./installmentScan.spec";
import { openAiGate, refuse } from "./lib/aiGate";
import { newAttempt, settleAttempt } from "./lib/captures";
import { admitScan } from "./receiptScan";
import { reserveVoice } from "./voiceEntry";

const isInstallmentScanInput = Schema.is(InstallmentScanInput);

const scan = FunctionImpl.make(
    spec,
    "scan",
    Effect.fn("InstallmentScan.scan")(
        function* scan(args) {
            const ctx = yield* ActionCtx;
            const attempt = newAttempt(args.captureId);
            const { model } = yield* openAiGate(ctx, {
                admit: Effect.fn("InstallmentScan.scanRungs")(function* scanRungs(caller: UserIdentity) {
                    if (!isInstallmentScanInput(args)) {
                        return yield* refuse("invalid");
                    }
                    yield* args.fromOri && args.captureId !== undefined
                        ? reserveVoice(attempt)
                        : admitScan(caller, attempt);
                }),
                args,
                route: route({ feature: "installment_scan" }),
            });
            return yield* readInstallmentPlan(model, [args.image, ...(args.moreImages ?? [])], {
                accounts: args.accounts,
                currency: args.currency,
                language: args.language,
                regionCode: args.regionCode,
                today: args.today,
            }).pipe(
                Effect.onExit((exit) =>
                    settleAttempt(ctx, attempt.attemptId, Exit.isSuccess(exit) && exit.value.plan !== null)
                )
            );
        },
        Effect.catchTags({ AiRefused: ({ status }) => Effect.succeed(failure(status)) }),
        Effect.orDie
    )
);

export default GroupImpl.make(spec).pipe(Layer.provide(scan), GroupImpl.finalize);
