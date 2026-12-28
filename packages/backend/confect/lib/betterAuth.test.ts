/// <reference types="vite/client" />

import betterAuthTest from "@convex-dev/better-auth/test";
import rateLimiterTest from "@convex-dev/rate-limiter/test";
import workpoolTest from "@convex-dev/workpool/test";
import { isDynamicBaseURLConfig, resolveDynamicBaseURL } from "better-auth";
import { verifyProviderIdToken } from "better-auth/oauth2";
import { apple as appleProvider } from "better-auth/social-providers";
import { convexTest } from "convex-test";
import * as Schema from "effect/Schema";
import { decodeJwt, exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import schema from "../../convex/schema";
import { authLimiter, EmailLimit } from "./authLimits";
import { authUserById } from "./authUser";
import { createAuth } from "./betterAuth";
import { EMAIL_CODE_TTL_SECONDS } from "./email";
import { guestLimiter } from "./guestLimits";
import { runEdge } from "./runEdge";
import { sha256Hex } from "./sha256Hex";

const modules = import.meta.glob("../../convex/**/*.ts");

const isAddressLimit = Schema.is(Schema.Literals(["emailAuth", "passwordPerAddress"]));
const isEmailBucket = Schema.is(Schema.Struct({ key: Schema.String, name: EmailLimit }));

/** A throwaway P-256 key, only so `generateAppleClientSecret` has something to sign with. */
const APPLE_TEST_KEY = `-----BEGIN PRIVATE KEY-----
MIGHAgEAMBMGByqGSM49AgEGCCqGSM49AwEHBG0wawIBAQQgXkjMeO1+ck8HgMHC
ipgW4DI3YYzFM8Yv1eUf0Bv2ID6hRANCAASSDa0TEa2kqSLgNw30wzl0sObor81R
Hz8YSjsV6hhmjjG3X5hJep3DQh4aSLJLnzqlGwbmhKpI+3vuaqtsaErm
-----END PRIVATE KEY-----`;

const baseUrlWith = async (vars: Record<string, string>) => {
    for (const [name, value] of Object.entries(vars)) {
        vi.stubEnv(name, value);
    }
    const t = convexTest(schema, modules);
    return await t.run(async (ctx) => createAuth(ctx).options.baseURL);
};

const resolveApple = async (vars: Record<string, string>) => {
    vi.stubEnv("APPLE_CLIENT_ID", "com.tryoutlayr.app");
    vi.stubEnv("APPLE_TEAM_ID", "TEAM123456");
    vi.stubEnv("APPLE_KEY_ID", "KEY1234567");
    vi.stubEnv("APPLE_PRIVATE_KEY", APPLE_TEST_KEY);
    for (const [name, value] of Object.entries(vars)) {
        vi.stubEnv(name, value);
    }
    vi.resetModules();
    const { createAuth: build } = await import("./betterAuth");
    const t = convexTest(schema, modules);
    const apple = await t.run(async (ctx) => {
        const factory = build(ctx).options.socialProviders?.apple;
        return typeof factory === "function" ? await factory() : factory;
    });
    if (!apple) {
        throw new Error("Apple provider is missing");
    }
    return apple;
};

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.useRealTimers();
});

describe("auth base url", () => {
    it("falls back to the deployment site url when SITE_URL is unset", async () => {
        const baseURL = await baseUrlWith({
            CONVEX_SITE_URL: "https://example-deployment.convex.site",
            SITE_URL: "",
        });

        expect(baseURL).toStrictEqual({
            allowedHosts: ["example-deployment.convex.site"],
            fallback: "https://example-deployment.convex.site",
            protocol: "https",
        });
    });

    it("prefers an explicit SITE_URL over the deployment site url", async () => {
        const baseURL = await baseUrlWith({
            CONVEX_SITE_URL: "https://example-deployment.convex.site",
            SITE_URL: "https://app.tryoutlayr.com",
        });

        expect(baseURL).toStrictEqual({
            allowedHosts: ["app.tryoutlayr.com", "example-deployment.convex.site"],
            fallback: "https://app.tryoutlayr.com",
            protocol: "https",
        });
    });

    it("builds https callbacks for a request that reached the proxy over http", async () => {
        const baseURL = await baseUrlWith({
            CONVEX_SITE_URL: "https://example-deployment.convex.site",
            SITE_URL: "https://tryoutlayr.com",
        });
        if (!isDynamicBaseURLConfig(baseURL)) {
            throw new Error("Expected a dynamic base url");
        }
        const proxied = new Request("http://tryoutlayr.com/api/auth/sign-in/social", {
            headers: { "x-forwarded-host": "tryoutlayr.com", "x-forwarded-proto": "http" },
        });

        expect(resolveDynamicBaseURL(baseURL, proxied, "/api/auth", true)).toBe("https://tryoutlayr.com/api/auth");
    });
});

describe("auth", () => {
    it("signs in on the web with the Services ID and keeps verifying native id tokens against the bundle id", async () => {
        const apple = await resolveApple({ APPLE_WEB_CLIENT_ID: "com.danestves.outlayr.si" });
        const { privateKey, publicKey } = await generateKeyPair("RS256");
        const jwk = { ...(await exportJWK(publicKey)), alg: "RS256", kid: "apple-test" };
        vi.stubGlobal(
            "fetch",
            vi.fn(async () => Response.json({ keys: [jwk] }))
        );
        const nativeIdToken = await new SignJWT({ nonce: "native-nonce" })
            .setProtectedHeader({ alg: "RS256", kid: "apple-test" })
            .setIssuer("https://appleid.apple.com")
            .setAudience("com.tryoutlayr.app")
            .setSubject("001234.apple-subject")
            .setIssuedAt()
            .setExpirationTime("10m")
            .sign(privateKey);

        expect(apple.clientId).toBe("com.danestves.outlayr.si");
        expect(decodeJwt(apple.clientSecret).sub).toBe("com.danestves.outlayr.si");
        await expect(verifyProviderIdToken(appleProvider(apple), nativeIdToken, "native-nonce")).resolves.toBeTruthy();
    });

    it("disables Better Auth public deletion while the resumable job owns deletion", async () => {
        const t = convexTest(schema, modules);

        const enabled = await t.run(async (ctx) => createAuth(ctx).options.user?.deleteUser?.enabled);

        expect(enabled).toBeFalsy();
    });
});

describe("Notion", () => {
    it("links as an import source but never opens a session", async () => {
        vi.stubEnv("NOTION_CLIENT_ID", "notion-client");
        vi.stubEnv("NOTION_CLIENT_SECRET", "notion-secret");
        const t = convexTest(schema, modules);
        betterAuthTest.register(t);
        rateLimiterTest.register(t);

        const response = await t.fetch("/api/auth/sign-in/social", {
            body: JSON.stringify({ callbackURL: "/", provider: "notion" }),
            headers: { "content-type": "application/json", origin: "http://localhost:3000" },
            method: "POST",
        });

        expect(response.status).toBe(403);
    });
});

interface SentEmail {
    subject: string;
    text: string;
    to: string[];
}

function stubEmail(): SentEmail[] {
    const sent: SentEmail[] = [];
    vi.stubGlobal(
        "fetch",
        vi.fn(async (_url: string, init?: RequestInit) => {
            sent.push(JSON.parse(String(init?.body)));
            return Response.json({ errors: [], success: true });
        })
    );
    return sent;
}

function emailAuth() {
    vi.useFakeTimers();
    const t = convexTest(schema, modules);
    betterAuthTest.register(t);
    rateLimiterTest.register(t);
    workpoolTest.register(t, "emailPool");
    const drain = () => t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(1000));
    const post = async (path: string, body: Record<string, string>, language = "en", caller = "198.51.100.1") => {
        const response = await t.fetch(`/api/auth${path}`, {
            body: JSON.stringify(body),
            headers: {
                "accept-language": language,
                "cf-connecting-ip": caller,
                "content-type": "application/json",
                origin: "http://localhost:3000",
            },
            method: "POST",
        });
        const raw = await response.text();
        const json: { code?: string; token?: string | null } = JSON.parse(raw);
        return {
            ...json,
            cookie: response.headers.get("set-cookie"),
            headers: [...response.headers].toSorted(([a], [b]) => a.localeCompare(b)),
            raw,
            status: response.status,
            statusText: response.statusText,
        };
    };
    return { drain, post, t };
}

const codeIn = (email: SentEmail | undefined) => email?.text.match(/\d{6}/)?.[0] ?? "";

async function nthCode(drain: () => Promise<void>, sent: SentEmail[], count: number) {
    await drain();
    expect(sent).toHaveLength(count);
    return codeIn(sent.at(-1));
}

describe("email sign-in", () => {
    const credentials = { email: "ana@example.com", name: "", password: "correct horse" };

    it("confirms the address with a code before it opens a session", async () => {
        const sent = stubEmail();
        const { drain, post } = emailAuth();

        await expect(post("/sign-up/email", credentials)).resolves.toMatchObject({ status: 200, token: null });
        await nthCode(drain, sent, 1);
        await expect(post("/sign-in/email", credentials)).resolves.toMatchObject({
            code: "EMAIL_NOT_VERIFIED",
            status: 403,
        });
        const verified = await post("/email-otp/verify-email", {
            email: credentials.email,
            otp: await nthCode(drain, sent, 2),
        });

        expect(sent[0]).toMatchObject({
            subject: expect.stringContaining("Your Outlayr code"),
            to: [credentials.email],
        });
        expect(verified).toMatchObject({ status: 200, token: expect.any(String) });
        await drain();
        expect(sent.map(({ subject }) => subject).slice(2)).toStrictEqual(["Your Outlayr account is ready"]);
    });

    it("signs up with no email provider by logging the code", async () => {
        vi.stubEnv("CLOUDFLARE_ACCOUNT_ID", "");
        vi.stubEnv("CLOUDFLARE_EMAIL_TOKEN", "");
        vi.stubEnv("EMAIL_FROM", "");
        const network = vi.fn();
        vi.stubGlobal("fetch", network);
        const log = vi.spyOn(console, "log").mockReturnValue(undefined);
        const { post } = emailAuth();

        await expect(post("/sign-up/email", credentials)).resolves.toMatchObject({ status: 200, token: null });
        const logged = log.mock.calls.map(([line]) => String(line)).find((line) => line.includes("Your Outlayr code"));
        const verified = await post("/email-otp/verify-email", {
            email: credentials.email,
            otp: logged?.match(/\d{6}/)?.[0] ?? "",
        });

        expect(verified).toMatchObject({ status: 200, token: expect.any(String) });
        expect(network).not.toHaveBeenCalled();
    });

    it("refuses to start a code when the email provider is half set up", async () => {
        const sent = stubEmail();
        vi.stubEnv("EMAIL_PROVIDER", "smtp");
        const { drain, post } = emailAuth();

        await expect(post("/sign-up/email", credentials)).resolves.toMatchObject({ status: 503 });
        await expect(post("/email-otp/request-password-reset", { email: credentials.email })).resolves.toMatchObject({
            status: 503,
        });
        vi.stubEnv("EMAIL_PROVIDER", "cloudflare");
        await expect(post("/sign-up/email", credentials)).resolves.toMatchObject({ status: 200, token: null });
        await drain();
        expect(sent.map(({ subject }) => subject)).toStrictEqual([expect.stringContaining("Your Outlayr code")]);
    });

    it("keeps verified password sign-in while email is broken, without sending codes", async () => {
        const sent = stubEmail();
        const { drain, post } = emailAuth();
        const pending = { ...credentials, email: "bea@example.com" };
        await post("/sign-up/email", credentials);
        await post("/email-otp/verify-email", { email: credentials.email, otp: await nthCode(drain, sent, 1) });
        await post("/sign-up/email", pending);
        await drain();
        expect(sent).toHaveLength(3);
        vi.stubEnv("EMAIL_PROVIDER", "sendgrid");

        await expect(post("/sign-in/email", credentials)).resolves.toMatchObject({
            status: 200,
            token: expect.any(String),
        });
        const errors = vi.spyOn(console, "error").mockReturnValue(undefined);
        await expect(post("/sign-in/email", pending)).resolves.toMatchObject({
            code: "EMAIL_NOT_VERIFIED",
            status: 403,
        });
        expect(errors).not.toHaveBeenCalled();
        await expect(post("/sign-up/email", { ...credentials, email: "cy@example.com" })).resolves.toMatchObject({
            status: 503,
        });
        expect(sent).toHaveLength(3);
    });

    it("answers a taken address like a new one and tells its owner instead", async () => {
        const sent = stubEmail();
        const { drain, post } = emailAuth();

        await post("/sign-up/email", credentials);
        const again = await post("/sign-up/email", { ...credentials, password: "another password" }, "es-419");

        expect(again).toMatchObject({ status: 200, token: null });
        await drain();
        expect(sent.at(-1)?.subject).toBe("Ya tienes una cuenta de Outlayr");
    });

    it("still lists sessions days after signing in", async () => {
        const sent = stubEmail();
        const { drain, post, t } = emailAuth();
        await post("/sign-up/email", credentials);
        const { cookie } = await post("/email-otp/verify-email", {
            email: credentials.email,
            otp: await nthCode(drain, sent, 1),
        });

        vi.advanceTimersByTime(2 * 24 * 60 * 60 * 1000);
        const response = await t.fetch("/api/auth/list-sessions", {
            headers: { cookie: cookie ?? "", origin: "http://localhost:3000" },
        });

        expect(response.status).toBe(200);
        await expect(response.json()).resolves.toHaveLength(1);
    });

    it("stops trying passwords for one address after ten attempts", async () => {
        stubEmail();
        const { post } = emailAuth();
        const statuses: number[] = [];

        for (let attempt = 0; attempt < 11; attempt += 1) {
            statuses.push((await post("/sign-in/email", credentials)).status);
        }

        expect(statuses.slice(0, 10)).toStrictEqual(Array.from({ length: 10 }, () => 401));
        expect(statuses.at(-1)).toBe(429);
    });
});

describe("failed codes", () => {
    const password = "correct horse";
    const nobody = "nobody@example.com";
    const otherThan = (code: string) => (code === "000000" ? "111111" : "000000");
    // Callers of their own, so each guess reaches the code instead of a caller's limit.
    const guessers = ["192.0.2.1", "192.0.2.2", "192.0.2.3", "192.0.2.4", "192.0.2.5"];

    function codeAuth() {
        const sent = stubEmail();
        const auth = emailAuth();
        const latestCode = async () => {
            await auth.drain();
            return codeIn(sent.findLast(({ text }) => /\d{6}/u.test(text)));
        };
        return { ...auth, latestCode };
    }

    it("answers a wrong, expired or used-up verification code like one never sent", async () => {
        const { advance, latestCode, post } = { ...codeAuth(), advance: vi.advanceTimersByTime };
        const none = await post("/email-otp/verify-email", { email: nobody, otp: "000000" });
        expect(none).toMatchObject({ code: "INVALID_OTP", status: 400 });

        await post("/sign-up/email", { email: "ana@example.com", name: "", password });
        const code = await latestCode();
        for (const caller of guessers) {
            await expect(
                post("/email-otp/verify-email", { email: "ana@example.com", otp: otherThan(code) }, "en", caller)
            ).resolves.toStrictEqual(none);
        }
        await expect(post("/email-otp/verify-email", { email: "ana@example.com", otp: code })).resolves.toStrictEqual(
            none
        );

        await post("/sign-up/email", { email: "bea@example.com", name: "", password });
        const late = await latestCode();
        advance((EMAIL_CODE_TTL_SECONDS + 1) * 1000);
        await expect(post("/email-otp/verify-email", { email: "bea@example.com", otp: late })).resolves.toStrictEqual(
            none
        );

        await post("/email-otp/send-verification-otp", { email: "bea@example.com", type: "email-verification" });
        await expect(
            post("/email-otp/verify-email", { email: "bea@example.com", otp: await latestCode() })
        ).resolves.toMatchObject({ status: 200, token: expect.any(String) });
    });

    it("answers a wrong, expired or used-up reset code like one never sent", async () => {
        const { latestCode, post } = codeAuth();
        const email = "cy@example.com";
        const reset = (otp: string, to = email, caller?: string) =>
            post("/email-otp/reset-password", { email: to, otp, password: "new password!" }, "en", caller);
        const check = (otp: string, to = email, caller?: string) =>
            post("/email-otp/check-verification-otp", { email: to, otp, type: "forget-password" }, "en", caller);
        const none = await reset("000000", nobody);
        expect(none).toMatchObject({ code: "INVALID_OTP", status: 400 });
        await expect(check("000000", nobody)).resolves.toStrictEqual(none);

        await post("/sign-up/email", { email, name: "", password });
        await post("/email-otp/verify-email", { email, otp: await latestCode() });
        await post("/email-otp/request-password-reset", { email });
        const code = await latestCode();
        for (const [index, caller] of guessers.entries()) {
            const guess = index % 2 === 0 ? check : reset;
            await expect(guess(otherThan(code), email, caller)).resolves.toStrictEqual(none);
        }
        await expect(reset(code)).resolves.toStrictEqual(none);

        await post("/email-otp/request-password-reset", { email });
        const late = await latestCode();
        vi.advanceTimersByTime((EMAIL_CODE_TTL_SECONDS + 1) * 1000);
        await expect(check(late)).resolves.toStrictEqual(none);

        await post("/email-otp/request-password-reset", { email });
        const fresh = await latestCode();
        await expect(check(fresh)).resolves.toMatchObject({ status: 200 });
        await expect(reset(fresh)).resolves.toMatchObject({ status: 200 });
        await expect(post("/sign-in/email", { email, password: "new password!" })).resolves.toMatchObject({
            status: 200,
            token: expect.any(String),
        });
    });
});

describe("email limits per caller", () => {
    const owner = { email: "ana@example.com", name: "", password: "correct horse" };
    const stranger = "203.0.113.9";

    // A sign-in with no password spends the limits like a guess but skips hashing one, which keeps these tests fast.
    const spendPasswordTries = async (
        post: ReturnType<typeof emailAuth>["post"],
        email: string,
        caller: string,
        count: number
    ) => {
        const responses = [];
        for (let attempt = 0; attempt < count; attempt += 1) {
            responses.push(await post("/sign-in/email", { email }, "en", caller));
        }
        return responses;
    };

    async function verifiedOwner() {
        const sent = stubEmail();
        const auth = emailAuth();
        await auth.post("/sign-up/email", owner);
        await auth.post("/email-otp/verify-email", { email: owner.email, otp: await nthCode(auth.drain, sent, 1) });
        return auth;
    }

    it("lets the owner sign in after a stranger spends that address's code requests and password tries", async () => {
        const { post } = await verifiedOwner();
        for (let attempt = 0; attempt < 10; attempt += 1) {
            await post("/email-otp/request-password-reset", { email: owner.email }, "en", stranger);
        }
        await spendPasswordTries(post, owner.email, stranger, 10);

        await expect(post("/sign-in/email", { ...owner, password: "guess" }, "en", stranger)).resolves.toMatchObject({
            status: 429,
        });
        await expect(post("/sign-in/email", owner)).resolves.toMatchObject({ status: 200, token: expect.any(String) });
    });

    it("caps sends to one address across callers, keyed on the auth secret", async () => {
        stubEmail();
        const { post } = emailAuth();
        const send = (email: string, ip: number) =>
            post("/email-otp/request-password-reset", { email }, "en", `192.0.2.${ip}`);
        for (let ip = 1; ip <= 10; ip += 1) {
            await expect(send(owner.email, ip)).resolves.toMatchObject({ status: 200 });
        }
        await expect(send(owner.email.toUpperCase(), 11)).resolves.toMatchObject({ status: 429 });

        vi.stubEnv("BETTER_AUTH_SECRET", crypto.randomUUID());
        await expect(send(owner.email, 12)).resolves.toMatchObject({ status: 200 });
    });

    it("still caps password tries for one address spread over many callers", async () => {
        const { post } = await verifiedOwner();
        const tries = [];
        for (const caller of ["192.0.2.1", "192.0.2.2", "192.0.2.3"]) {
            tries.push(...(await spendPasswordTries(post, owner.email, caller, 10)));
        }

        expect(tries.map(({ status }) => status)).toStrictEqual(Array.from({ length: 30 }, () => 400));
        await expect(post("/sign-in/email", owner, "en", "192.0.2.4")).resolves.toMatchObject({ status: 429 });
    });

    it("keeps the owner's pending code alive while a stranger guesses it", async () => {
        const sent = stubEmail();
        const { drain, post } = emailAuth();
        await post("/sign-up/email", owner);
        const code = await nthCode(drain, sent, 1);
        const wrong = code === "000000" ? "111111" : "000000";

        const strangerTries: number[] = [];
        for (let attempt = 0; attempt < 6; attempt += 1) {
            strangerTries.push(
                (await post("/email-otp/verify-email", { email: owner.email, otp: wrong }, "en", stranger)).status
            );
        }

        await expect(post("/email-otp/verify-email", { email: owner.email, otp: code })).resolves.toMatchObject({
            status: 200,
            token: expect.any(String),
        });
        expect(strangerTries.at(-1)).toBe(429);
    });

    it("answers a limited address with an account the same as one without", async () => {
        const sent = stubEmail();
        const { drain, post } = emailAuth();
        await post("/sign-up/email", owner);
        const wrong = (await nthCode(drain, sent, 1)) === "000000" ? "111111" : "000000";
        const limited = async (email: string) => {
            const responses = await spendPasswordTries(post, email, stranger, 10);
            responses.push(await post("/sign-in/email", { email, password: "guess" }, "en", stranger));
            for (let attempt = 0; attempt < 4; attempt += 1) {
                responses.push(await post("/email-otp/verify-email", { email, otp: wrong }, "en", stranger));
            }
            return responses.map(({ cookie, headers, raw, status, statusText }) => ({
                cookie,
                headers,
                raw,
                status,
                statusText,
            }));
        };

        const taken = await limited(owner.email);

        expect(taken.map(({ status }) => status)).toStrictEqual([
            ...Array.from({ length: 10 }, () => 400),
            429,
            400,
            400,
            400,
            429,
        ]);
        await expect(limited("nobody@example.com")).resolves.toStrictEqual(taken);
    });

    it("keeps the address and its unkeyed hashes out of scheduled jobs and address bucket keys", async () => {
        stubEmail();
        const { post, t } = emailAuth();
        const email = "Ana@Example.com";
        await post("/sign-in/email", { email });
        await post("/email-otp/request-password-reset", { email });
        const jobs = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
        const args = JSON.stringify(jobs.map((job) => job.args));
        for (const address of [email, email.toLowerCase()]) {
            expect(args).not.toContain(address);
            expect(args).not.toContain(await runEdge(sha256Hex(address)));
        }
        const buckets = jobs.flatMap(({ name, args: [arg] }) =>
            name.includes("forgetEmailCaller") && isEmailBucket(arg) ? [arg] : []
        );
        for (const name of ["passwordPerAddress", "emailAuth"] as const) {
            const key = buckets.find((bucket) => bucket.name === name)?.key;
            expect(key).toMatch(/^[A-Za-z0-9+/]{43}=$/);
            const bucket = await t.run((ctx) => authLimiter.getValue(ctx, name, { key }));
            expect(bucket.ts).not.toBe(0);
        }
    });

    it("keeps each address bucket until an hour after its last write", async () => {
        const MINUTE = 60 * 1000;
        stubEmail();
        const { post, t } = emailAuth();
        const spend = async () => {
            await post("/sign-in/email", { email: owner.email });
            await post("/email-otp/request-password-reset", { email: owner.email });
        };
        await spend();
        const jobs = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
        const buckets = jobs.flatMap(({ args: [arg] }) =>
            isEmailBucket(arg) && isAddressLimit(arg.name) ? [arg] : []
        );
        expect(buckets).toHaveLength(2);
        const values = () =>
            t.run(async (ctx) => Promise.all(buckets.map(({ key, name }) => authLimiter.getValue(ctx, name, { key }))));

        vi.advanceTimersByTime(50 * MINUTE);
        await spend();
        const lastWrite = await values();
        vi.advanceTimersByTime(10 * MINUTE);
        await t.finishInProgressScheduledFunctions();
        await expect(values()).resolves.toStrictEqual(lastWrite);

        vi.advanceTimersByTime(50 * MINUTE);
        await t.finishInProgressScheduledFunctions();
        expect((await values()).map(({ ts }) => ts)).toStrictEqual([0, 0]);
    });

    it("drops a caller's buckets an hour after its last try, not before", async () => {
        const MINUTE = 60 * 1000;
        const sent = stubEmail();
        const { drain, post, t } = emailAuth();
        await post("/sign-up/email", owner);
        const wrong = (await nthCode(drain, sent, 1)) === "000000" ? "111111" : "000000";
        const guess = () => post("/email-otp/verify-email", { email: owner.email, otp: wrong }, "en", stranger);
        await post("/sign-in/email", { ...owner, password: "guess" }, "en", stranger);
        await guess();
        const jobs = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
        const buckets = new Map(
            jobs.flatMap(({ args: [arg] }) =>
                isEmailBucket(arg) && !isAddressLimit(arg.name) ? [[arg.name, arg.key]] : []
            )
        );
        const touchedAt = (name: typeof EmailLimit.Type) =>
            t.run(async (ctx) => (await authLimiter.getValue(ctx, name, { key: buckets.get(name) ?? "" })).ts);
        expect([...buckets.keys()].toSorted()).toStrictEqual(["codeFailuresPerCaller", "passwordPerCaller"]);

        vi.advanceTimersByTime(50 * MINUTE);
        await guess();
        vi.advanceTimersByTime(10 * MINUTE);
        await t.finishInProgressScheduledFunctions();

        await expect(touchedAt("passwordPerCaller")).resolves.toBe(0);
        await expect(touchedAt("codeFailuresPerCaller")).resolves.not.toBe(0);
        await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(60 * MINUTE));
        await expect(touchedAt("codeFailuresPerCaller")).resolves.toBe(0);
    });
});

describe("guest sign-in", () => {
    const MINUTE = 60 * 1000;

    function guestAuth() {
        vi.useFakeTimers();
        const t = convexTest(schema, modules);
        betterAuthTest.register(t);
        rateLimiterTest.register(t);
        const signIn = async (address: string) => {
            const response = await t.fetch("/api/auth/sign-in/anonymous", {
                body: "{}",
                headers: {
                    "cf-connecting-ip": address,
                    "content-type": "application/json",
                    origin: "http://localhost:3000",
                },
                method: "POST",
            });
            return response.status;
        };
        const signInTimes = async (address: string, count: number) => {
            const statuses: number[] = [];
            for (let attempt = 0; attempt < count; attempt += 1) {
                statuses.push(await signIn(address));
            }
            return statuses;
        };
        const callerKeys = async () => {
            const jobs = await t.run(async (ctx) => ctx.db.system.query("_scheduled_functions").collect());
            return new Set(jobs.map((job): string => job.args[0].key));
        };
        const bucketTouchedAt = (key: string) =>
            t.run(async (ctx) => (await guestLimiter.getValue(ctx, "guestSignInPerCaller", { key })).ts);
        return { bucketTouchedAt, callerKeys, signIn, signInTimes, t };
    }

    it("limits each caller on its own so one caller cannot lock out new guests", async () => {
        const { callerKeys, signIn, signInTimes } = guestAuth();

        const statuses = await signInTimes("2001:db8:1:2::1", 10);
        statuses.push(await signIn("2001:db8:1:2:ffff::9"));

        expect(statuses).toStrictEqual([...Array.from({ length: 10 }, () => 200), 429]);
        await expect(signIn("203.0.113.7")).resolves.toBe(200);
        const keys = [...(await callerKeys())];
        expect(keys).toHaveLength(2);
        expect(keys.some((key) => key.includes("2001:db8") || key.includes("203.0.113.7"))).toBeFalsy();
    });

    it("drops a caller's bucket only once it has refilled", async () => {
        const { bucketTouchedAt, callerKeys, signInTimes, t } = guestAuth();
        await signInTimes("203.0.113.7", 1);
        vi.advanceTimersByTime(50 * MINUTE);
        await signInTimes("203.0.113.7", 9);

        vi.advanceTimersByTime(10 * MINUTE);
        await t.finishInProgressScheduledFunctions();

        await expect(signInTimes("203.0.113.7", 3)).resolves.toStrictEqual([200, 200, 429]);
        const [key = ""] = await callerKeys();
        await t.finishAllScheduledFunctions(() => vi.advanceTimersByTime(60 * MINUTE));
        await expect(bucketTouchedAt(key)).resolves.toBe(0);
    });
});

describe("a guest signing in to an account", () => {
    const credentials = { email: "ana@example.com", name: "", password: "correct horse" };

    async function guestAndAccount() {
        const sent = stubEmail();
        const { drain, post, t } = emailAuth();
        await post("/sign-up/email", credentials);
        await post("/email-otp/verify-email", { email: credentials.email, otp: await nthCode(drain, sent, 1) });
        const send = (path: string, body: Record<string, string>, cookie = "") =>
            t.fetch(`/api/auth${path}`, {
                body: JSON.stringify(body),
                headers: { "content-type": "application/json", cookie, origin: "http://localhost:3000" },
                method: "POST",
            });
        const started = await send("/sign-in/anonymous", {});
        const { user }: { user: { id: string } } = await started.json();
        const cookie = started.headers
            .getSetCookie()
            .map((line) => line.split(";")[0])
            .join("; ");
        const userIs = (userId: string) => t.run((ctx) => authUserById(ctx, userId));
        return {
            guestId: user.id,
            links: () => t.run(({ db }) => db.query("guestLinks").collect()),
            signIn: () => send("/sign-in/email", credentials, cookie),
            t,
            userIs,
        };
    }

    it("records which account the guest became before the guest is deleted", async () => {
        const { guestId, links, signIn, userIs } = await guestAndAccount();

        const response = await signIn();
        const { user }: { user: { id: string } } = await response.json();

        expect(response.status).toBe(200);
        await expect(links()).resolves.toMatchObject([{ accountId: user.id, guestId }]);
        await expect(userIs(guestId)).resolves.toBeNull();
    });

    it("keeps the guest, still able to try again, when that can't be recorded", async () => {
        const { guestId, signIn, t, userIs } = await guestAndAccount();
        // Two links of one guest make every lookup of it fail.
        const twins = await t.run(({ db }) =>
            Promise.all(
                ["a", "b"].map((accountId) =>
                    db.insert("guestLinks", { accountId, guestId, retirement: null, unwanted: false })
                )
            )
        );

        const status = await signIn()
            .then((response) => response.status)
            .catch(() => 500);
        expect(status).toBe(500);
        await expect(userIs(guestId)).resolves.toMatchObject({ isAnonymous: true });

        await t.run(async ({ db }) => {
            await Promise.all(twins.map((twin) => db.delete(twin)));
        });
        await expect(signIn()).resolves.toMatchObject({ status: 200 });
        await expect(userIs(guestId)).resolves.toBeNull();
    });
});
