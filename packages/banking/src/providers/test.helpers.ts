import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as HttpClient from "effect/http/HttpClient";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as Layer from "effect/Layer";

import type { BankingError } from "../provider";

export interface Recorded {
    readonly body: string;
    readonly method: string;
    readonly url: string;
}

export const failureOf = async (effect: Effect.Effect<unknown, BankingError>) => {
    const exit = await Effect.runPromiseExit(effect);
    if (Exit.isSuccess(exit)) {
        throw new Error("Expected a failure");
    }
    const reason = exit.cause.reasons.find((candidate) => candidate._tag === "Fail");
    if (reason === undefined || reason._tag !== "Fail") {
        throw new Error("Expected a typed failure");
    }
    return reason.error;
};

export const failureReason = async (effect: Effect.Effect<unknown, BankingError>) => (await failureOf(effect)).reason;

export const stubHttp = (respond: (request: Recorded) => Response) => {
    const requests: Recorded[] = [];
    const http = HttpClient.make((request) =>
        Effect.gen(function* recordRequest() {
            const web = yield* HttpClientRequest.toWeb(request).pipe(Effect.orDie);
            const recorded = { body: yield* Effect.promise(() => web.text()), method: web.method, url: web.url };
            requests.push(recorded);
            return HttpClientResponse.fromWeb(request, respond(recorded));
        })
    );
    return { layer: Layer.succeed(HttpClient.HttpClient, http), requests };
};

export const NO_HTTP = Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make(() => Effect.die(new Error("unexpected HTTP request")))
);
