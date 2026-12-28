import { expo } from "@better-auth/expo";
import * as MutationRunner from "@confect/server/MutationRunner";
import { createClient } from "@convex-dev/better-auth";
import type { AuthFunctions, GenericCtx } from "@convex-dev/better-auth";
import { convex, crossDomain } from "@convex-dev/better-auth/plugins";
import { requireActionCtx, requireRunMutationCtx } from "@convex-dev/better-auth/utils";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { makeSignature, symmetricDecrypt } from "better-auth/crypto";
import { betterAuth } from "better-auth/minimal";
import { emailOTP } from "better-auth/plugins";
import { anonymous } from "better-auth/plugins/anonymous";
import { ConvexError } from "convex/values";
import * as Clock from "effect/Clock";
import * as Console from "effect/Console";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";
import { importPKCS8, SignJWT } from "jose";

import { components, internal } from "../../convex/_generated/api";
import type { DataModel } from "../../convex/_generated/dataModel";
import type { MutationCtx } from "../../convex/_generated/server";
import authConfig from "../../convex/auth.config";
import type { EmailLimit } from "./authLimits";
import { authUserById } from "./authUser";
import { callerAddress } from "./callerAddress";
import { authSettings } from "./config";
import { accountExistsEmail, codeEmail, EMAIL_CODE_TTL_SECONDS, EmailError, emailLanguage } from "./email";
import type { Email } from "./email";
import { emailSetup } from "./emailSetup";
import { GUEST_BUCKET_REFILL_MS, guestLimiter } from "./guestLimits";
import { AppleLifecycleError, appleCredentialLifecycle } from "./providerLifecycle";
import { runEdge, runEdgeSync } from "./runEdge";
import { sendEmail } from "./sendEmail";

function allowedHosts(siteUrl: string, convexSiteUrl: Option.Option<string>) {
    return [...new Set([siteUrl, ...Option.toArray(convexSiteUrl)].map((url) => new URL(url).host))];
}

const LONGEST_COOKIE_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;
const CONVEX_JWT_SECONDS = 24 * 60 * 60;

/** Codes go out per address, so one inbox cannot be flooded or its codes guessed from many IPs. */
const EMAIL_SENDING_PATHS = new Set([
    "/email-otp/request-email-change",
    "/email-otp/request-password-reset",
    "/email-otp/send-verification-otp",
    "/sign-up/email",
]);

const emailProblem = Effect.gen(function* emailProblem() {
    const setup = yield* emailSetup;
    return setup.provider === "unconfigured"
        ? Option.some(new EmailError({ provider: setup.requested, reason: "unconfigured" }).message)
        : Option.none<string>();
}).pipe(Effect.catch((error) => Effect.succeed(Option.some(error.message))));

const CODE_CHECK_PATHS = new Set([
    "/email-otp/check-verification-otp",
    "/email-otp/reset-password",
    "/email-otp/verify-email",
]);

const isAuthAttempt = (path: string) =>
    path.startsWith("/sign-in/") || CODE_CHECK_PATHS.has(path) || EMAIL_SENDING_PATHS.has(path);

// The refused sign-in alert counts these in PostHog Logs (docs/operations/backend-logs.md). Path and status only:
// an email or address here would be kept for 90 days. A 5xx is our outage, not a refusal.
const logAuthRefusal = (path: string, status: number) =>
    status >= 500 ? Effect.void : Effect.logWarning("auth.refused").pipe(Effect.annotateLogs({ path, status }));

/** More than a stranger's `codeFailuresPerCaller`, so the owner keeps tries on a code someone else has guessed at. */
const CODE_TRIES = 5;

interface EmailEndpoint {
    readonly body: unknown;
    readonly context: { readonly secret: string };
    readonly headers?: Headers | undefined;
    readonly path: string;
    readonly request?: Request | undefined;
}

// Both keys come from the request alone, so an address with an account and one without spend and answer alike.
const emailKeys = Effect.fn("BetterAuth.emailKeys")(function* emailKeys(endpoint: EmailEndpoint) {
    const body = decodeEmailBody(endpoint.body);
    if (Option.isNone(body)) {
        return Option.none<{ perAddress: string; perCaller: string }>();
    }
    const address = ("email" in body.value ? body.value.email : body.value.newEmail).trim().toLowerCase();
    const caller = callerAddress(endpoint.request?.headers ?? endpoint.headers ?? new Headers(), 48);
    const perCaller = yield* Effect.promise(() =>
        makeSignature(`${address}|${Option.getOrElse(caller, () => "unknown")}`, endpoint.context.secret)
    );
    const perAddress = yield* Effect.promise(() => makeSignature(address, `${endpoint.context.secret}:perAddress`));
    return Option.some({ perAddress, perCaller });
});

const spendEmailCaller = (ctx: GenericCtx<DataModel>, name: typeof EmailLimit.Type, key: string, refund = false) =>
    Effect.promise(() =>
        requireRunMutationCtx(ctx).runMutation(internal.guests.spendEmailCaller, { key, name, refund })
    );

const emailAllowed = Effect.fn("BetterAuth.emailAllowed")(function* emailAllowed(
    ctx: GenericCtx<DataModel>,
    path: string,
    { perAddress, perCaller }: { perAddress: string; perCaller: string }
) {
    if (path === "/sign-in/email") {
        return (
            (yield* spendEmailCaller(ctx, "passwordPerCaller", perCaller)) &&
            (yield* spendEmailCaller(ctx, "passwordPerAddress", perAddress))
        );
    }
    // Spent up front so parallel guesses can't all pass; a right code is credited back in `hooks.after`.
    if (CODE_CHECK_PATHS.has(path)) {
        return yield* spendEmailCaller(ctx, "codeFailuresPerCaller", perCaller);
    }
    if (EMAIL_SENDING_PATHS.has(path)) {
        return yield* spendEmailCaller(ctx, "emailAuth", perAddress);
    }
    return true;
});

const creditRightCode = Effect.fn("BetterAuth.creditRightCode")(function* creditRightCode(
    ctx: GenericCtx<DataModel>,
    endpoint: EmailEndpoint
) {
    const keys = yield* emailKeys(endpoint);
    if (Option.isSome(keys)) {
        yield* spendEmailCaller(ctx, "codeFailuresPerCaller", keys.value.perCaller, true);
    }
});

// The limiter never deletes a bucket, so the address is stored only as an HMAC and `guests.forgetCaller` drops the
// bucket once it has refilled: the privacy policy keeps a guest's IP address only on its sessions.
const limitGuestCaller = Effect.fn("BetterAuth.limitGuestCaller")(function* limitGuestCaller(
    ctx: GenericCtx<DataModel>,
    address: string,
    secret: string
) {
    const key = yield* Effect.promise(() => makeSignature(address, secret));
    const { ok } = yield* Effect.promise(() =>
        guestLimiter.limit(requireRunMutationCtx(ctx), "guestSignInPerCaller", { key })
    );
    if (ok) {
        yield* Effect.promise(() =>
            requireActionCtx(ctx).scheduler.runAfter(GUEST_BUCKET_REFILL_MS, internal.guests.forgetCaller, { key })
        );
    }
    return ok;
});

const decodeEmailBody = Schema.decodeUnknownOption(
    Schema.Union([Schema.Struct({ email: Schema.String }), Schema.Struct({ newEmail: Schema.String })])
);

const CODE_PURPOSES = new Map<string, "change" | "reset" | "verify">([
    ["change-email", "change"],
    ["email-verification", "verify"],
    ["forget-password", "reset"],
]);

const decodeProviderBody = Schema.decodeUnknownOption(Schema.Struct({ provider: Schema.String }));

const decodeHiddenCodeFailure = Schema.decodeUnknownOption(
    Schema.Struct({ code: Schema.Literals(["OTP_EXPIRED", "TOO_MANY_ATTEMPTS"]) })
);

// An expired or used-up code answered apart from a wrong one tells a guesser that an address has a code pending.
// `hooks.after` can swap the error body but not its status, so the response is replaced whole.
const uniformCodeFailures = {
    id: "uniform-code-failures",
    onResponse: async (response) => {
        if (response.status !== 400 && response.status !== 403) {
            return;
        }
        const body: unknown = await response
            .clone()
            .json()
            .catch(() => null);
        if (Option.isNone(decodeHiddenCodeFailure(body))) {
            return;
        }
        // Serialized the way Better Auth serializes its own errors, so the bytes and status text match too.
        const invalid = APIError.from("BAD_REQUEST", { code: "INVALID_OTP", message: "Invalid OTP" });
        const headers = new Headers(response.headers);
        headers.delete("content-length");
        return {
            response: Response.json(invalid.body, {
                headers,
                status: invalid.statusCode,
                statusText: invalid.status.toString(),
            }),
        };
    },
} satisfies BetterAuthPlugin;

const MISSING_AUTH_OWNER = "MISSING_AUTH_OWNER";
async function requireAuthOwner(ctx: MutationCtx, { userId }: { userId: string }) {
    // Fresh sign-ins can recover a deletion secret until the final transaction removes the user.
    if (!(await authUserById(ctx, userId))) {
        throw new ConvexError(MISSING_AUTH_OWNER);
    }
}

const authFunctions: AuthFunctions = { onCreate: internal.accountDeletion.onCreate };
export const authComponent = createClient<DataModel>(components.betterAuth, {
    authFunctions,
    triggers: {
        account: { onCreate: requireAuthOwner },
        session: { onCreate: requireAuthOwner },
    },
});
export const { onCreate } = authComponent.triggersApi();

// Only ConvexError data crosses the mutation boundary. Better Auth needs an APIError at the HTTP edge.
function authAdapter(ctx: GenericCtx<DataModel>) {
    if (!("runAction" in ctx)) {
        return authComponent.adapter(ctx);
    }
    const runMutation: typeof ctx.runMutation = async (ref, ...args) => {
        try {
            return await ctx.runMutation(ref, ...args);
        } catch (error) {
            if (error instanceof ConvexError && error.data === MISSING_AUTH_OWNER) {
                throw new APIError("UNAUTHORIZED", { message: "Account no longer exists" });
            }
            throw error;
        }
    };
    return authComponent.adapter({ ...ctx, runMutation });
}

/** Apple's client secret is an ES256 JWT valid six months at most, so it is minted per request. */
const generateAppleClientSecret = Effect.fn("BetterAuth.generateAppleClientSecret")(function* generateAppleClientSecret(
    clientId: string,
    teamId: string,
    keyId: string,
    privateKey: string
) {
    const key = yield* Effect.tryPromise({
        catch: (cause) => new AppleLifecycleError({ cause, reason: "clientSecretFailed" }),
        try: () => importPKCS8(privateKey, "ES256"),
    });
    const now = Math.floor((yield* Clock.currentTimeMillis) / 1000);
    return yield* Effect.tryPromise({
        catch: (cause) => new AppleLifecycleError({ cause, reason: "clientSecretFailed" }),
        try: () =>
            new SignJWT({})
                .setProtectedHeader({ alg: "ES256", kid: keyId })
                .setIssuer(teamId)
                .setSubject(clientId)
                .setAudience("https://appleid.apple.com")
                .setIssuedAt(now)
                .setExpirationTime(now + 180 * 24 * 60 * 60)
                .sign(key),
    });
});

interface AppleCredentials {
    clientId: string;
    keyId: string;
    privateKey: Redacted.Redacted;
    teamId: string;
    webClientId: string;
}

export function appleRevokeClients({ clientId, keyId, privateKey, teamId, webClientId }: AppleCredentials) {
    return [...new Set([clientId, webClientId])].map((id) => ({
        clientId: id,
        clientSecret: generateAppleClientSecret(id, teamId, keyId, Redacted.value(privateKey)),
    }));
}

function createAuth(ctx: GenericCtx<DataModel>) {
    const {
        apple: appleConfig,
        convexSiteUrl,
        google: googleConfig,
        nativeAppUrl,
        notion: notionConfig,
        siteUrl,
    } = runEdgeSync(authSettings);
    const emailBlocked = runEdgeSync(emailProblem);

    const recordMail = (name: "claimWelcome" | "rememberLanguage", userId: string, headers: Headers | undefined) =>
        runEdge(
            Effect.tryPromise(() =>
                requireRunMutationCtx(ctx).runMutation(internal.mail[name], {
                    language: emailLanguage(headers),
                    userId,
                })
            ).pipe(Effect.ignoreCause({ log: true, message: `mail.${name} failed` }))
        );

    const deliverEmail = (to: string, email: Email) =>
        sendEmail(to, email).pipe(
            Effect.asVoid,
            Effect.provide(MutationRunner.layer(requireActionCtx(ctx).runMutation))
        );

    return betterAuth({
        account: {
            accountLinking: { allowDifferentEmails: true, trustedProviders: ["notion"] },
            encryptOAuthTokens: true,
            updateAccountOnSignIn: false,
        },
        advanced: { trustedProxyHeaders: true },
        // Its per-IP counts live in one isolate's memory and it reads x-forwarded-for, which Convex doesn't get, so it
        // would share one bucket between every caller; the limits in `hooks.before` stand in for it.
        rateLimit: { enabled: false },
        baseURL: {
            allowedHosts: allowedHosts(siteUrl, convexSiteUrl),
            fallback: siteUrl,
            protocol: new URL(siteUrl).protocol === "http:" ? "http" : "https",
        },
        database: authAdapter(ctx),
        databaseHooks: {
            user: {
                create: {
                    after: async (user, endpoint) => {
                        if (user.emailVerified) {
                            await recordMail("claimWelcome", user.id, endpoint?.request?.headers ?? endpoint?.headers);
                        }
                    },
                },
                update: {
                    after: async (user, endpoint) => {
                        if (user.emailVerified && endpoint?.path === "/email-otp/change-email") {
                            await requireRunMutationCtx(ctx).runMutation(internal.mail.emailChanged, {
                                userId: user.id,
                            });
                        }
                        // A password reset only updates the user when its code is also the first verification.
                        if (
                            user.emailVerified &&
                            (endpoint?.path === "/email-otp/verify-email" ||
                                endpoint?.path === "/email-otp/reset-password")
                        ) {
                            await recordMail("claimWelcome", user.id, endpoint.request?.headers ?? endpoint.headers);
                        }
                    },
                },
            },
        },
        // The app uses neither: codes only confirm an address or reset a password.
        disabledPaths: ["/forget-password/email-otp", "/send-verification-email", "/sign-in/email-otp"],
        emailAndPassword: {
            enabled: true,
            onExistingUserSignUp: ({ user }, request) =>
                runEdge(deliverEmail(user.email, accountExistsEmail(emailLanguage(request?.headers)))),
            requireEmailVerification: true,
            revokeSessionsOnPasswordReset: true,
        },
        emailVerification: {
            autoSignInAfterVerification: true,
            sendOnSignIn: Option.isNone(emailBlocked),
        },
        hooks: {
            after: createAuthMiddleware(async (endpoint) => {
                const { returned } = endpoint.context;
                if (isAPIError(returned) && isAuthAttempt(endpoint.path)) {
                    await runEdge(logAuthRefusal(endpoint.path, returned.statusCode));
                }
                if (CODE_CHECK_PATHS.has(endpoint.path) && !isAPIError(returned)) {
                    await runEdge(creditRightCode(ctx, endpoint));
                    return;
                }
                if (endpoint.path !== "/convex/token") {
                    return;
                }
                const session = await getSessionFromCtx(endpoint);
                if (session) {
                    await recordMail(
                        "rememberLanguage",
                        session.user.id,
                        endpoint.request?.headers ?? endpoint.headers
                    );
                }
            }),
            before: createAuthMiddleware((endpoint) =>
                runEdge(
                    Effect.gen(function* before() {
                        if (
                            endpoint.path === "/sign-in/social" &&
                            Option.exists(decodeProviderBody(endpoint.body), ({ provider }) => provider === "notion")
                        ) {
                            return yield* Effect.fail(
                                new APIError("FORBIDDEN", { message: "Notion is not a sign-in method" })
                            );
                        }
                        // Only `guests.retire` cleans up a guest, and `disableDeleteAnonymousUser` would also keep a
                        // linked one.
                        if (endpoint.path === "/delete-anonymous-user") {
                            return yield* Effect.fail(
                                new APIError("FORBIDDEN", { message: "A guest is removed when it signs in" })
                            );
                        }
                        if (endpoint.path === "/sign-in/anonymous") {
                            const caller = callerAddress(
                                endpoint.request?.headers ?? endpoint.headers ?? new Headers()
                            );
                            const callerOk = yield* Option.match(caller, {
                                onNone: () => Effect.succeed(true),
                                onSome: (address) => limitGuestCaller(ctx, address, endpoint.context.secret),
                            });
                            const { ok } = callerOk
                                ? yield* Effect.promise(() =>
                                      guestLimiter.limit(requireRunMutationCtx(ctx), "guestSignIn")
                                  )
                                : { ok: false };
                            if (!ok) {
                                return yield* Effect.fail(
                                    new APIError("TOO_MANY_REQUESTS", { message: "Too many guest sign-ins" })
                                );
                            }
                        }
                        if (EMAIL_SENDING_PATHS.has(endpoint.path) && Option.isSome(emailBlocked)) {
                            yield* Console.error(emailBlocked.value);
                            return yield* Effect.fail(
                                new APIError("SERVICE_UNAVAILABLE", { message: "Email is not set up on this server" })
                            );
                        }
                        const keys = yield* emailKeys(endpoint);
                        if (Option.isSome(keys) && !(yield* emailAllowed(ctx, endpoint.path, keys.value))) {
                            return yield* Effect.fail(
                                new APIError("TOO_MANY_REQUESTS", { message: "Too many attempts for this email" })
                            );
                        }
                    }).pipe(
                        Effect.tapError((error) =>
                            isAuthAttempt(endpoint.path) ? logAuthRefusal(endpoint.path, error.statusCode) : Effect.void
                        )
                    )
                )
            ),
        },
        plugins: [
            appleCredentialLifecycle(
                Option.isSome(appleConfig)
                    ? {
                          clientId: appleConfig.value.clientId,
                          clientSecret: generateAppleClientSecret(
                              appleConfig.value.clientId,
                              appleConfig.value.teamId,
                              appleConfig.value.keyId,
                              Redacted.value(appleConfig.value.privateKey)
                          ),
                          revokeClients: appleRevokeClients(appleConfig.value),
                      }
                    : null,
                {
                    resumeUserId: Effect.fn("BetterAuth.resumeUserId")(function* resumeUserId(resumeSecret: string) {
                        if (!("runQuery" in ctx)) {
                            return yield* new AppleLifecycleError({ reason: "resumeFailed" });
                        }
                        return yield* Effect.tryPromise({
                            catch: (cause) => new AppleLifecycleError({ cause, reason: "resumeFailed" }),
                            try: () => ctx.runQuery(internal.accountDeletion.resumeUserId, { resumeSecret }),
                        });
                    }),
                }
            ),
            emailOTP({
                allowedAttempts: CODE_TRIES,
                changeEmail: { enabled: true },
                expiresIn: EMAIL_CODE_TTL_SECONDS,
                overrideDefaultEmailVerification: Option.isNone(emailBlocked),
                sendVerificationOTP: ({ email, otp, type }, endpoint) =>
                    runEdge(
                        Effect.gen(function* sendVerificationOTP() {
                            const purpose = CODE_PURPOSES.get(type);
                            if (purpose === undefined) {
                                return;
                            }
                            const language = emailLanguage(endpoint?.request?.headers ?? endpoint?.headers);
                            yield* deliverEmail(email, codeEmail(otp, purpose, language));
                        })
                    ),
                storeOTP: "hashed",
            }),
            anonymous({
                // A failure fails the sign-in on purpose. The plugin deletes the guest next, and without a link nobody
                // could ever open their chats again. The guest is still signed in and can try once more.
                onLinkAccount: async ({ anonymousUser, newUser }) => {
                    if (newUser.user.isAnonymous !== true && newUser.user.id !== anonymousUser.user.id) {
                        await requireRunMutationCtx(ctx).runMutation(internal.guests.link, {
                            accountId: newUser.user.id,
                            guestId: anonymousUser.user.id,
                        });
                    }
                },
            }),
            expo(),
            crossDomain({ siteUrl }),
            convex({
                authConfig,
                jwks: process.env.JWKS,
                jwksRotateOnTokenGenerationError: true,
                jwt: { expirationSeconds: CONVEX_JWT_SECONDS },
            }),
            uniformCodeFailures,
        ],
        session: {
            expiresIn: LONGEST_COOKIE_MAX_AGE_SECONDS,
            // Freshness counts from sign-in and the app has no re-sign-in step, so any freshAge breaks
            // listing sessions and unlinking.
            freshAge: 0,
        },
        socialProviders: {
            // Better Auth drops a provider whole on `enabled: false`, so the configured branch must never return it.
            apple: () =>
                runEdge(
                    Effect.gen(function* appleProvider() {
                        if (Option.isNone(appleConfig)) {
                            return {
                                clientId: "",
                                clientSecret: "",
                                enabled: false,
                            };
                        }
                        const apple = appleConfig.value;
                        return {
                            appBundleIdentifier: apple.clientId,
                            clientId: apple.webClientId,
                            clientSecret: yield* generateAppleClientSecret(
                                apple.webClientId,
                                apple.teamId,
                                apple.keyId,
                                Redacted.value(apple.privateKey)
                            ),
                            enabled: true,
                        };
                    })
                ),
            google: Option.isSome(googleConfig)
                ? {
                      clientId: [googleConfig.value.clientIdWeb, googleConfig.value.clientIdIos],
                      clientSecret: Redacted.value(googleConfig.value.clientSecret),
                      prompt: "select_account consent",
                  }
                : {
                      clientId: [],
                      clientSecret: "",
                  },
            notion: {
                clientId: Option.match(notionConfig, { onNone: () => "", onSome: ({ clientId }) => clientId }),
                clientSecret: Option.match(notionConfig, {
                    onNone: () => "",
                    onSome: ({ clientSecret }) => Redacted.value(clientSecret),
                }),
                disableImplicitSignUp: true,
                disableSignUp: true,
                enabled: Option.isSome(notionConfig),
            },
        },
        trustedOrigins: [siteUrl, nativeAppUrl, "exp://", "https://appleid.apple.com"],
        user: {
            deleteUser: {
                enabled: false,
            },
        },
    });
}

async function linkedAccessToken(ctx: GenericCtx<DataModel>, providerId: string, userId: string): Promise<string> {
    const auth = createAuth(ctx);
    const { internalAdapter } = await auth.$context;
    const accounts = await internalAdapter.findAccounts(userId);
    const account = accounts.find((linked) => linked.providerId === providerId);
    if (account === undefined) {
        throw new Error(`No ${providerId} account is linked`);
    }
    const tokens = await auth.api.getAccessToken({ body: { accountId: account.id, userId } });
    return tokens.accessToken;
}

async function decryptStoredToken(ctx: GenericCtx<DataModel>, data: string): Promise<string> {
    const { secretConfig } = await createAuth(ctx).$context;
    return symmetricDecrypt({ data, key: secretConfig });
}

export { createAuth, decryptStoredToken, linkedAccessToken };
