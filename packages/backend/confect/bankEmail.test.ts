/// <reference types="vite/client" />

import rateLimiterTest from "@convex-dev/rate-limiter/test";
import workpoolTest from "@convex-dev/workpool/test";
import { AI_CONSENT_VERSION } from "@outlayr/money/contract";
import revenuecatTest from "convex-revenuecat/test";
import { convexTest } from "convex-test";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, describe, expect, it, test, vi } from "vite-plus/test";

import { api, internal } from "../convex/_generated/api";
import type { Id } from "../convex/_generated/dataModel";
import schema from "../convex/schema";
import { processMessage } from "./bankEmail";
import type { BankEmailPipeline, Filing, OpenedEmail } from "./bankEmail";
import { receiveBankEmail } from "./bankEmailReceive";
import { purgeUserBatch } from "./lib/account";
import { BANK_EMAIL_PATH, RECIPIENT_HEADER, SIGNATURE_HEADER, signDelivery } from "./lib/bankEmailWire";
import { runEdge } from "./lib/runEdge";
import { authenticatedAs, grantPro, modules, revokePro, seedAuthUser, seedProUser } from "./test.helpers";
import type { SeededIdentity } from "./test.helpers";

const SECRET = "s".repeat(40);
const NOW = Date.UTC(2026, 10, 28);
const HOUR = 3_600_000;
const BANK = "avisos@banesco.com";
const SHOP = "recibos@tienda.example.com";
const GOOGLE = "forwarding-noreply@google.com";

type TestClient = ReturnType<typeof setup>;

function setup() {
    const t = convexTest(schema, modules);
    rateLimiterTest.register(t);
    revenuecatTest.register(t);
    workpoolTest.register(t, "bankEmailPool");
    return t;
}

interface Mail {
    body?: string;
    from: string;
    id?: string;
    result?: "fail" | "pass";
}

function rawMail({ body = "Compra por 10", from, id = "m1", result = "pass" }: Mail) {
    const domain = from.slice(from.indexOf("@") + 1);
    return new TextEncoder().encode(
        [
            `Authentication-Results: mx.cloudflare.net; dmarc=${result} header.from=${domain}`,
            `From: Someone <${from}>`,
            `Message-ID: <${id}@example.com>`,
            "Subject: Aviso",
            "",
            body,
        ].join("\r\n")
    ).buffer;
}

async function deliver(
    t: TestClient,
    recipient: string,
    mail: Mail,
    signed: { recipient?: string; secret?: string } = {}
) {
    const raw = rawMail(mail);
    const signature = await signDelivery(signed.secret ?? SECRET, signed.recipient ?? recipient, raw, Date.now());
    return await t.action(async (ctx) => {
        const response = await runEdge(
            receiveBankEmail(
                ctx,
                new Request(`https://example.convex.site${BANK_EMAIL_PATH}`, {
                    body: raw,
                    headers: { [RECIPIENT_HEADER]: recipient, [SIGNATURE_HEADER]: signature },
                    method: "POST",
                })
            )
        );
        return response.status;
    });
}

async function turnOn(t: TestClient, user: SeededIdentity) {
    const result = await authenticatedAs(t, user).mutation(api.bankEmail.turnOn, { aiConsent: AI_CONSENT_VERSION });
    if (result.kind !== "on") {
        throw new Error(`not turned on: ${result.kind}`);
    }
    return result.address;
}

const messages = (t: TestClient) => t.run((ctx) => ctx.db.query("bankEmailMessages").collect());
const rawCount = (t: TestClient) => t.run(async (ctx) => (await ctx.db.query("bankEmailRaw").collect()).length);
const statuses = async (t: TestClient) => (await messages(t)).map(({ status }) => status);

async function onlyMessage(t: TestClient) {
    const [message, ...others] = await messages(t);
    if (message === undefined || others.length > 0) {
        throw new Error("expected one message");
    }
    return message;
}

function fakePipeline(opened: Partial<OpenedEmail> = {}, overrides: Partial<BankEmailPipeline<string>> = {}) {
    const filed: Filing<string>[] = [];
    const reads: string[] = [];
    const pipeline: BankEmailPipeline<string> = {
        file: (_, filing) => {
            filed.push(filing);
            return Effect.succeed({ entryId: "entry-1" });
        },
        open: () =>
            Effect.succeed({
                date: NOW,
                forwardedBy: null,
                from: `Banesco <${BANK}>`,
                subject: "Aviso",
                text: "Compra",
                ...opened,
            }),
        read: (_, { text }) => {
            reads.push(text);
            return Effect.succeed({ read: "facts", status: "ok" });
        },
        ...overrides,
    };
    return { filed, pipeline, reads };
}

const run = (t: TestClient, messageId: Id<"bankEmailMessages">, pipeline: BankEmailPipeline<string>) =>
    t.action((ctx) => runEdge(processMessage(ctx, messageId, pipeline)));

beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    vi.stubEnv("BANK_EMAIL_SECRET", SECRET);
    vi.stubEnv("BANK_EMAIL_DOMAIN", "inbox.example.com");
    vi.stubEnv("BANK_EMAIL_ACCOUNTS", "all");
});

afterEach(() => {
    vi.unstubAllEnvs();
    vi.useRealTimers();
});

describe("who an email reaches", () => {
    it("files a bank's email for the owner of the address and keeps none of it", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await turnOn(t, await seedProUser(t));
        await expect(deliver(t, await turnOn(t, owner), { from: BANK })).resolves.toBe(202);

        const { filed, pipeline } = fakePipeline();
        await run(t, (await onlyMessage(t))._id, pipeline);

        expect(filed).toMatchObject([{ bank: "Banesco", read: "facts", trust: "verified", userId: owner.userId }]);
        await expect(onlyMessage(t)).resolves.toMatchObject({
            entryId: "entry-1",
            status: "filed",
            userId: owner.userId,
        });
        await expect(rawCount(t)).resolves.toBe(0);
    });

    it("refuses a delivery signed with another secret or for another address", async () => {
        const t = setup();
        const address = await turnOn(t, await seedProUser(t));
        const other = await turnOn(t, await seedProUser(t));

        await expect(deliver(t, address, { from: BANK }, { secret: "x".repeat(40) })).resolves.toBe(401);
        await expect(deliver(t, address, { from: BANK }, { recipient: other })).resolves.toBe(401);
        await expect(messages(t)).resolves.toStrictEqual([]);
    });

    it("stops the old address the moment it is replaced", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const old = await turnOn(t, owner);
        const replaced = await authenticatedAs(t, owner).mutation(api.bankEmail.replaceAddress, {});

        await expect(deliver(t, old, { from: BANK })).resolves.toBe(404);
        expect(replaced.kind === "on" && (await deliver(t, replaced.address, { from: BANK }))).toBe(202);
    });
});

describe("who an email is from", () => {
    it("never keeps or reads an email that fails the check, and lets the real one through after it", async () => {
        const t = setup();
        const address = await turnOn(t, await seedProUser(t));
        await deliver(t, address, { from: BANK, result: "fail" });

        await expect(statuses(t)).resolves.toStrictEqual(["unverified"]);
        await expect(rawCount(t)).resolves.toBe(0);

        await deliver(t, address, { from: BANK });
        await expect(statuses(t)).resolves.toStrictEqual(["unverified", "queued"]);
    });

    it("reads nothing from a new sender until its owner, and nobody else, allows it", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const stranger = await seedProUser(t);
        await deliver(t, await turnOn(t, owner), { from: SHOP });
        const { _id } = await onlyMessage(t);
        const { filed, pipeline, reads } = fakePipeline();

        await run(t, _id, pipeline);
        expect(reads).toStrictEqual([]);
        await expect(statuses(t)).resolves.toStrictEqual(["waiting"]);

        const [sender] = await authenticatedAs(t, owner).query(api.bankEmail.senders, {});
        expect(sender).toMatchObject({ sender: SHOP, status: "waiting" });
        const answer = { decision: "allow" as const, senderId: sender.id };
        await expect(authenticatedAs(t, stranger).mutation(api.bankEmail.decideSender, answer)).resolves.toStrictEqual({
            kind: "notFound",
        });
        await expect(statuses(t)).resolves.toStrictEqual(["waiting"]);

        await authenticatedAs(t, owner).mutation(api.bankEmail.decideSender, answer);
        await run(t, _id, pipeline);
        expect(filed).toMatchObject([{ bank: "tienda.example.com", trust: "verified" }]);
    });

    it("treats the bank in a hand-forwarded email as a claim", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await deliver(t, await turnOn(t, owner), { from: owner.email });
        const { filed, pipeline } = fakePipeline({ forwardedBy: owner.email });
        await run(t, (await onlyMessage(t))._id, pipeline);

        expect(filed).toMatchObject([{ bank: "Banesco", trust: "unverified" }]);
    });

    it("makes a hand-forwarded email from someone else wait", async () => {
        const t = setup();
        const stranger = await seedAuthUser(t);
        await deliver(t, await turnOn(t, await seedProUser(t)), { from: stranger.email });

        await expect(statuses(t)).resolves.toStrictEqual(["waiting"]);
    });
});

test("takes the same email once, however often it is delivered", async () => {
    const t = setup();
    const address = await turnOn(t, await seedProUser(t));
    await deliver(t, address, { from: BANK });
    await expect(deliver(t, address, { from: BANK })).resolves.toBe(202);
    await deliver(t, address, { body: "Compra por 11", from: BANK });

    await expect(statuses(t)).resolves.toStrictEqual(["queued", "queued"]);
});

describe("when emails may be read", () => {
    it("drops mail while Pro is over, keeps the address, and resumes with Pro", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const address = await turnOn(t, owner);
        await deliver(t, address, { from: BANK });
        const { _id } = await onlyMessage(t);
        await revokePro(t, owner);

        await expect(deliver(t, address, { from: BANK, id: "m2" })).resolves.toBe(202);
        const { pipeline, reads } = fakePipeline();
        await run(t, _id, pipeline);
        expect(reads).toStrictEqual([]);
        await expect(statuses(t)).resolves.toStrictEqual(["dropped"]);
        await expect(rawCount(t)).resolves.toBe(0);
        await expect(authenticatedAs(t, owner).query(api.bankEmail.setup, {})).resolves.toMatchObject({
            address,
            paused: "proEnded",
        });

        await grantPro(t, owner);
        await deliver(t, address, { from: BANK, id: "m3" });
        await expect(statuses(t)).resolves.toStrictEqual(["dropped", "queued"]);
    });

    it("files nothing when the user turns it off while the model is reading", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await deliver(t, await turnOn(t, owner), { from: BANK });
        const { filed, pipeline } = fakePipeline(
            {},
            {
                read: () =>
                    Effect.promise(async () => {
                        await authenticatedAs(t, owner).mutation(api.bankEmail.turnOff, { forget: false });
                        return { read: "facts", status: "ok" as const };
                    }),
            }
        );
        await run(t, (await onlyMessage(t))._id, pipeline);

        expect(filed).toStrictEqual([]);
    });

    it("reads nothing under an older consent than the current one", async () => {
        const t = setup();
        const address = await turnOn(t, await seedProUser(t));
        await t.run(async (ctx) => {
            for (const { _id } of await ctx.db.query("bankEmailAddresses").collect()) {
                await ctx.db.patch(_id, { aiConsent: AI_CONSENT_VERSION - 1 });
            }
        });
        await deliver(t, address, { from: BANK });

        await expect(messages(t)).resolves.toStrictEqual([]);
    });
});

describe("how long an email is kept", () => {
    it("deletes an unanswered email within 24 hours", async () => {
        const t = setup();
        await deliver(t, await turnOn(t, await seedProUser(t)), { from: SHOP });
        await expect(rawCount(t)).resolves.toBe(1);

        vi.advanceTimersByTime(24 * HOUR);
        await t.finishInProgressScheduledFunctions();

        await expect(rawCount(t)).resolves.toBe(0);
        await expect(statuses(t)).resolves.toStrictEqual(["expired"]);
    });

    it("keeps the email's words out of an error the reader throws", async () => {
        const t = setup();
        await deliver(t, await turnOn(t, await seedProUser(t)), { from: BANK });
        const { pipeline } = fakePipeline({}, { read: () => Effect.die(new Error("Compra secreta")) });

        const failure = await run(t, (await onlyMessage(t))._id, pipeline).catch(String);
        expect(failure).toBe("Error: [bank email] read failed");
    });

    it("keeps the email for another try when the model fails", async () => {
        const t = setup();
        await deliver(t, await turnOn(t, await seedProUser(t)), { from: BANK });
        const { filed, pipeline } = fakePipeline(
            {},
            { read: () => Effect.succeed({ read: null, status: "providerError" }) }
        );

        await expect(run(t, (await onlyMessage(t))._id, pipeline)).rejects.toThrow("providerError");
        expect(filed).toStrictEqual([]);
        await expect(rawCount(t)).resolves.toBe(1);
    });

    it("leaves nothing behind when the account is deleted", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const address = await turnOn(t, owner);
        await deliver(t, address, { from: BANK });
        await deliver(t, address, { from: SHOP });
        while (!(await t.run((ctx) => runEdge(purgeUserBatch(ctx, owner.userId)))).done) {
            // One table a pass.
        }

        const left = await t.run((ctx) =>
            Promise.all(
                (["bankEmailAddresses", "bankEmailMessages", "bankEmailRaw", "bankEmailSenders"] as const).map(
                    async (table) => (await ctx.db.query(table).collect()).length
                )
            )
        );
        expect(left).toStrictEqual([0, 0, 0, 0]);
    });
});

describe("Google's confirmation", () => {
    const body = "ana@gmail.com\r\nCódigo: 740215896\r\nhttps://mail-settings.google.com/mail/vf-abc";

    it("shows the code to the owner alone, for one hour", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        const stranger = await seedProUser(t);
        await turnOn(t, stranger);
        await deliver(t, await turnOn(t, owner), { body, from: GOOGLE });

        await expect(authenticatedAs(t, owner).query(api.bankEmail.setup, {})).resolves.toMatchObject({
            forwarding: { code: "740215896", requestedBy: "ana@gmail.com" },
        });
        await expect(authenticatedAs(t, stranger).query(api.bankEmail.setup, {})).resolves.toMatchObject({
            forwarding: null,
        });

        vi.advanceTimersByTime(HOUR + 1000);
        await t.finishInProgressScheduledFunctions();
        await expect(authenticatedAs(t, owner).query(api.bankEmail.setup, {})).resolves.toMatchObject({
            forwarding: null,
            forwardingAt: expect.any(Number),
        });
    });

    it("ignores one that Google did not send", async () => {
        const t = setup();
        const owner = await seedProUser(t);
        await deliver(t, await turnOn(t, owner), { body, from: GOOGLE, result: "fail" });

        await expect(authenticatedAs(t, owner).query(api.bankEmail.setup, {})).resolves.toMatchObject({
            forwarding: null,
        });
    });
});

test("still takes the bank's email while junk floods the address", async () => {
    const t = setup();
    const owner = await seedProUser(t);
    const address = await turnOn(t, owner);
    for (let index = 0; index < 30; index += 1) {
        await deliver(t, address, { from: "x@example.com", id: `junk${index}`, result: "fail" });
    }
    await deliver(t, address, { from: BANK });

    const kept = await statuses(t);
    expect(kept.filter((status) => status === "unverified")).toHaveLength(20);
    expect(kept.at(-1)).toBe("queued");
    await expect(authenticatedAs(t, owner).query(api.bankEmail.setup, {})).resolves.toMatchObject({
        overLimitAt: expect.any(Number),
    });
});

test("opens to nobody without Pro or outside the beta", async () => {
    const t = setup();
    const free = await seedAuthUser(t);
    const args = { aiConsent: AI_CONSENT_VERSION };
    await expect(authenticatedAs(t, free).mutation(api.bankEmail.turnOn, args)).resolves.toStrictEqual({
        kind: "notPro",
    });

    const pro = await seedProUser(t);
    vi.stubEnv("BANK_EMAIL_ACCOUNTS", "someone@example.com");
    await expect(authenticatedAs(t, pro).mutation(api.bankEmail.turnOn, args)).resolves.toStrictEqual({
        kind: "unavailable",
    });
});

test("keeps a job that the pool gave up on from holding the email", async () => {
    const t = setup();
    await deliver(t, await turnOn(t, await seedProUser(t)), { from: BANK });
    const { _id } = await onlyMessage(t);
    await t.mutation(internal.bankEmail.settled, {
        context: { messageId: _id },
        result: { error: "x", kind: "failed" },
        workId: "w" as never,
    });

    await expect(rawCount(t)).resolves.toBe(0);
    await expect(statuses(t)).resolves.toStrictEqual(["failed"]);
});
