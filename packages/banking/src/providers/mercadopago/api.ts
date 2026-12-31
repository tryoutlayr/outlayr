import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientError from "effect/http/HttpClientError";
import * as HttpClientRequest from "effect/http/HttpClientRequest";
import type * as HttpClientResponse from "effect/http/HttpClientResponse";
import * as HttpIncomingMessage from "effect/http/HttpIncomingMessage";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

import type { PaymentCursor } from "./cursor";
import { PAGE_LIMIT } from "./cursor";
import type { Direction } from "./transform";

const API = "https://api.mercadopago.com";
const AUTHORIZE_URL = "https://auth.mercadopago.com/authorization";
const TIMEOUT = Duration.seconds(20);
// Nothing says whether `begin_date` includes its own instant, so ask from a moment earlier.
const BEGIN_SLACK_MS = 1000;

const Operation = Schema.Literals(["account", "exchange", "refresh", "search"]);
type Operation = typeof Operation.Type;

// It carries no cause: an HTTP or schema failure would take the payment, its URL and the account id into a log.
export class MercadoPagoError extends Schema.TaggedError<MercadoPagoError>()("MercadoPagoError", {
    operation: Operation,
    reason: Schema.Literals(["invalidGrant", "rateLimited", "rejected", "transport", "unauthorized"]),
    retryAfterMs: Schema.optional(Schema.Number),
    status: Schema.optional(Schema.Number),
}) {
    override get message(): string {
        const status = this.status === undefined ? "" : ` ${this.status}`;
        return `Mercado Pago ${this.operation} failed: ${this.reason}${status}`;
    }
}

export interface MercadoPagoApp {
    readonly clientId: string;
    readonly clientSecret: Redacted.Redacted;
    readonly redirectUri: string;
}

const Issued = Schema.Struct({
    access_token: Schema.String,
    expires_in: Schema.Number,
    refresh_token: Schema.String,
    user_id: Schema.Union([Schema.Number, Schema.String]),
});

const orNull = <S extends Schema.Constraint>(schema: S) =>
    Schema.optional(Schema.NullOr(schema).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(null)))));

const Id = Schema.Union([Schema.Number, Schema.String]);
const Money = Schema.optional(Schema.NullOr(Schema.Finite));

const Refund = Schema.Struct({
    amount: Schema.Finite,
    date_created: orNull(Schema.String),
    id: Id,
    status: orNull(Schema.String),
});

// Any text here can be missing, null or another shape, and none of it may cost the payment. The money may: a payment
// whose amounts cannot be read is better left out than filed wrong.
export const Payment = Schema.Struct({
    additional_info: orNull(
        Schema.Struct({ items: orNull(Schema.Array(Schema.NullOr(Schema.Struct({ title: orNull(Schema.String) })))) })
    ),
    currency_id: Schema.String.check(Schema.isPattern(/^[A-Z]{3}$/)),
    date_approved: orNull(Schema.String),
    date_created: orNull(Schema.String),
    date_last_updated: orNull(Schema.String),
    description: orNull(Schema.String),
    id: Id,
    operation_type: orNull(Schema.String),
    payment_type_id: orNull(Schema.String),
    point_of_interaction: orNull(Schema.Struct({ type: orNull(Schema.String) })),
    refunds: Schema.optional(
        Schema.NullOr(
            Schema.Array(Schema.NullOr(Refund).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(null)))))
        )
    ),
    statement_descriptor: orNull(Schema.String),
    status: Schema.String,
    transaction_amount: Schema.Finite,
    transaction_amount_refunded: Money,
    transaction_details: Schema.optional(
        Schema.NullOr(Schema.Struct({ net_received_amount: Money, total_paid_amount: Money }))
    ),
});
export type MercadoPagoPayment = typeof Payment.Type;

const Page = Schema.Struct({
    paging: Schema.optional(Schema.NullOr(Schema.Struct({ total: Schema.optional(Schema.NullOr(Schema.Number)) }))),
    // Null for a payment in a shape we cannot read, so it costs itself and not the page.
    results: Schema.Array(Schema.NullOr(Payment).pipe(Schema.catchDecoding(() => Effect.succeed(Option.some(null))))),
});

export interface PaymentPage {
    readonly payments: readonly (MercadoPagoPayment | null)[];
    readonly total: number | null;
}

const Account = Schema.Struct({
    email: orNull(Schema.String),
    first_name: orNull(Schema.String),
    last_name: orNull(Schema.String),
    nickname: orNull(Schema.String),
});

// What the person recognizes their account by.
export const AccountLabel = Schema.Struct({
    email: Schema.NullOr(Schema.String),
    name: Schema.NullOr(Schema.String),
});
export type AccountLabel = typeof AccountLabel.Type;

const isInvalidGrant = Schema.is(Schema.Struct({ error: Schema.Literal("invalid_grant") }));

const retryAfterOf = ({ headers }: HttpClientResponse.HttpClientResponse) => {
    const seconds = Number(headers["retry-after"]);
    return Number.isFinite(seconds) && seconds > 0 ? { retryAfterMs: seconds * 1000 } : {};
};

const refusal = Effect.fn("MercadoPago.refusal")(function* refusal(
    response: HttpClientResponse.HttpClientResponse,
    operation: Operation
) {
    const { status } = response;
    if (status === 429) {
        return new MercadoPagoError({ operation, reason: "rateLimited", status, ...retryAfterOf(response) });
    }
    if (status === 408 || status >= 500) {
        return new MercadoPagoError({ operation, reason: "transport", status });
    }
    const body = yield* HttpIncomingMessage.schemaBodyJson(Schema.Unknown)(response).pipe(Effect.option);
    if (Option.isSome(body) && isInvalidGrant(body.value)) {
        return new MercadoPagoError({ operation, reason: "invalidGrant", status });
    }
    return new MercadoPagoError({ operation, reason: status === 401 ? "unauthorized" : "rejected", status });
});

// Unexported on purpose: the token can move money, so the functions below are the only requests this app can make.
const send = <A, I>(request: HttpClientRequest.HttpClientRequest, schema: Schema.Codec<A, I>, operation: Operation) => {
    const lost = () => new MercadoPagoError({ operation, reason: "transport" });
    return HttpClient.execute(request).pipe(
        Effect.flatMap(
            (response): Effect.Effect<A, HttpClientError.HttpClientError | MercadoPagoError | Schema.SchemaError> =>
                response.status >= 200 && response.status < 300
                    ? HttpIncomingMessage.schemaBodyJson(schema)(response)
                    : refusal(response, operation).pipe(Effect.flatMap(Effect.fail))
        ),
        Effect.timeout(TIMEOUT),
        Effect.catchTags({ HttpClientError: lost, SchemaError: lost, TimeoutError: lost })
    );
};

export const authorizeUrl = (
    { clientId, redirectUri }: MercadoPagoApp,
    { challenge, state }: { readonly challenge: string; readonly state: string }
) =>
    `${AUTHORIZE_URL}?${new URLSearchParams({
        client_id: clientId,
        code_challenge: challenge,
        code_challenge_method: "S256",
        platform_id: "mp",
        redirect_uri: redirectUri,
        response_type: "code",
        state,
    })}`;

const tokenRequest = (
    { clientId, clientSecret }: MercadoPagoApp,
    grant: Readonly<Record<string, string>>,
    operation: "exchange" | "refresh"
) =>
    send(
        HttpClientRequest.post(`${API}/oauth/token`).pipe(
            HttpClientRequest.bodyJsonUnsafe({
                client_id: clientId,
                client_secret: Redacted.value(clientSecret),
                ...grant,
            })
        ),
        Issued,
        operation
    ).pipe(
        Effect.map((issued) => ({
            accessToken: issued.access_token,
            expiresInMs: issued.expires_in * 1000,
            ownerId: String(issued.user_id),
            refreshToken: issued.refresh_token,
        }))
    );

export const exchangeCode = (
    app: MercadoPagoApp,
    { code, verifier }: { readonly code: string; readonly verifier: string }
) =>
    tokenRequest(
        app,
        { code, code_verifier: verifier, grant_type: "authorization_code", redirect_uri: app.redirectUri },
        "exchange"
    );

export const refreshAccess = (app: MercadoPagoApp, refreshToken: string) =>
    tokenRequest(app, { grant_type: "refresh_token", refresh_token: refreshToken }, "refresh");

const authorized = (url: string, accessToken: string) =>
    HttpClientRequest.get(url).pipe(HttpClientRequest.bearerToken(accessToken));

export const accountLabel = (accessToken: string) =>
    send(authorized(`${API}/users/me`, accessToken), Account, "account").pipe(
        Effect.map(({ email, first_name, last_name, nickname }): AccountLabel => {
            const name = [first_name, last_name]
                .map((part) => part?.trim() ?? "")
                .join(" ")
                .trim();
            return { email: email?.trim() || null, name: name || nickname?.trim() || null };
        })
    );

const isoInstant = (at: number) => new Date(at).toISOString().replace("Z", "+00:00");

export const searchPayments = (
    accessToken: string,
    {
        cursor: { from, offset },
        direction,
        ownerId,
    }: { readonly cursor: PaymentCursor; readonly direction: Direction; readonly ownerId: string }
) => {
    const query = new URLSearchParams({
        [direction === "paid" ? "payer.id" : "collector.id"]: ownerId,
        criteria: "asc",
        limit: String(PAGE_LIMIT),
        offset: String(offset),
        sort: "date_last_updated",
    });
    if (from !== null) {
        query.set("range", "date_last_updated");
        query.set("begin_date", isoInstant(from - BEGIN_SLACK_MS));
        query.set("end_date", "NOW");
    }
    return send(authorized(`${API}/v1/payments/search?${query}`, accessToken), Page, "search").pipe(
        Effect.map(({ paging, results }): PaymentPage => ({ payments: results, total: paging?.total ?? null }))
    );
};
