import { getFunctionName } from "convex/server";
import * as Effect from "effect/Effect";
import { deleteItemAsync, getItemAsync, setItemAsync } from "expo-secure-store";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { Meta } from "@/data/app-meta-core";
import { openProfileRegistry } from "@/data/profile-registry";
import { migratedDatabase } from "@/db/test-database";

import { recoverDeletionSecret, resumePersistedCloudDeletion } from "./deletion-resume";
import { layer } from "./secure-storage";

const mockRevokeGoogleProviderSubject = vi.fn<(subject: string) => Effect.Effect<void>>(() => Effect.void);

const run = (options?: Parameters<typeof resumePersistedCloudDeletion>[0]) =>
    resumePersistedCloudDeletion(options).pipe(Effect.provide(layer));

vi.mock<typeof import("expo-secure-store")>(import("expo-secure-store"), async (importOriginal) => ({
    ...(await importOriginal()),
    deleteItemAsync: vi.fn<typeof import("expo-secure-store").deleteItemAsync>(),
    getItemAsync: vi.fn<typeof import("expo-secure-store").getItemAsync>(),
    setItemAsync: vi.fn<typeof import("expo-secure-store").setItemAsync>(),
}));
const signedIn = vi.hoisted(() => ({ as: null as string | null }));
vi.mock("@/lib/auth-client", () => ({
    authClient: {
        $store: {
            atoms: { session: { get: () => ({ data: signedIn.as === null ? null : { user: { id: signedIn.as } } }) } },
            notify: () => undefined,
        },
        signOut: () => {
            signedIn.as = null;
            return Promise.reject(new Error("offline"));
        },
    },
}));
vi.mock("@/lib/convex", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/convex")>()),
    cloudAction: vi.fn<typeof import("@/lib/convex").cloudAction>(),
    cloudMutation: vi.fn<typeof import("@/lib/convex").cloudMutation>(),
    cloudQuery: vi.fn<typeof import("@/lib/convex").cloudQuery>(),
    convex: {},
}));
vi.mock("@/lib/active-profile", () => ({ activeProfileId: () => undefined, readProfileSwitch: () => [] }));
vi.mock("@/lib/posthog", () => ({ posthog: null, resetAnalyticsIdentity: vi.fn() }));
vi.mock("@/lib/provider-revocation", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/provider-revocation")>()),
    revokeGoogleProviderSubject: (subject: string) => mockRevokeGoogleProviderSubject(subject),
}));

const mockedConvex = vi.mocked(await import("@/lib/convex"));

function cloudMocks() {
    return mockedConvex;
}

const calledMutations = () =>
    cloudMocks().cloudMutation.mock.calls.map(([mutation, args]) => [getFunctionName(mutation), args]);

describe("account confirmation", () => {
    const binding = { betterAuthUserId: "user", provider: "google", providerSubject: "subject" };
    const rotated = { receiptChallenge: "new-challenge", resumeSecret: "new-secret" };

    beforeEach(() => {
        vi.clearAllMocks();
        vi.mocked(getItemAsync).mockResolvedValue(JSON.stringify(binding));
        vi.mocked(setItemAsync).mockResolvedValue();
    });

    it("never arms a cloud marker with a new, unstarted deletion", async () => {
        mockedConvex.cloudMutation.mockReturnValueOnce(Effect.succeed({ ...rotated, phase: "prepared" }));
        const phase = await Effect.runPromise(recoverDeletionSecret("user").pipe(Effect.provide(layer)));
        expect(phase).toBe("prepared");
        expect(setItemAsync).not.toHaveBeenCalled();
    });

    it("leaves the marker blocked when an older server omits the job phase", async () => {
        mockedConvex.cloudMutation.mockReturnValueOnce(Effect.succeed(rotated));
        await Effect.runPromise(recoverDeletionSecret("user").pipe(Effect.provide(layer), Effect.flip));
        expect(setItemAsync).not.toHaveBeenCalled();
    });

    it("resumes a rotated secret after restart without revoking the provider again", async () => {
        mockedConvex.cloudMutation.mockReturnValueOnce(Effect.succeed({ ...rotated, phase: "providersRevoked" }));
        await Effect.runPromise(recoverDeletionSecret("user").pipe(Effect.provide(layer)));
        const stored = vi
            .mocked(setItemAsync)
            .mock.calls.find(([key]) => key === "outlayr.account-deletion-resume")?.[1];
        expect(JSON.parse(stored ?? "null")).toStrictEqual({
            ...rotated,
            provider: "google",
            providerSubject: "subject",
            userId: "user",
        });
        vi.mocked(getItemAsync).mockResolvedValue(stored ?? null);
        mockedConvex.cloudQuery
            .mockReturnValueOnce(Effect.succeed({ phase: "providersRevoked" }))
            .mockReturnValueOnce(Effect.succeed({ phase: "complete" }));
        mockedConvex.cloudMutation.mockReturnValueOnce(Effect.succeed({ phase: "complete" }));
        await Effect.runPromise(run({ clearOnComplete: false, required: true }));
        expect(calledMutations()).toStrictEqual([
            ["accountDeletion:prepare", {}],
            ["accountDeletion:advance", { resumeSecret: "new-secret" }],
        ]);
        expect(mockRevokeGoogleProviderSubject).not.toHaveBeenCalled();
    });
});

describe("resumePersistedCloudDeletion", () => {
    beforeEach(() => {
        vi.clearAllMocks();
        const { cloudMutation, cloudQuery } = cloudMocks();
        cloudQuery
            .mockReturnValueOnce(Effect.succeed({ phase: "prepared" }))
            .mockReturnValueOnce(Effect.succeed({ phase: "complete" }));
        cloudMutation
            .mockReturnValueOnce(Effect.succeed({ phase: "providersRevoked" }))
            .mockReturnValueOnce(Effect.succeed({ phase: "complete" }));
        vi.mocked(setItemAsync).mockResolvedValue();
        vi.mocked(deleteItemAsync).mockResolvedValue();
        vi.mocked(getItemAsync).mockResolvedValue(
            JSON.stringify({
                provider: "google",
                providerSubject: "provider-subject",
                receiptChallenge: "challenge",
                resumeSecret: "secret",
            })
        );
    });

    it("resumes a cloud marker through the sessionless provider receipt and deletion job", async () => {
        await Effect.runPromise(run({ clearOnComplete: false, required: true }));
        expect(mockRevokeGoogleProviderSubject).toHaveBeenCalledWith("provider-subject");
        expect(setItemAsync).toHaveBeenCalledWith(
            "outlayr.account-deletion-resume",
            expect.stringContaining("googleLocalReceipt")
        );
        expect(calledMutations()).toStrictEqual([
            ["accountDeletion:submitGoogleLocalReceipt", { receiptChallenge: "challenge", resumeSecret: "secret" }],
            ["accountDeletion:advance", { resumeSecret: "secret" }],
        ]);
        expect(deleteItemAsync).not.toHaveBeenCalled();
    });

    it("resumes a password account without revoking a provider", async () => {
        vi.mocked(getItemAsync).mockResolvedValue(
            JSON.stringify({
                provider: "password",
                providerSubject: "ana@example.com",
                receiptChallenge: "challenge",
                resumeSecret: "secret",
            })
        );

        await Effect.runPromise(run({ clearOnComplete: false, required: true }));

        expect(mockRevokeGoogleProviderSubject).not.toHaveBeenCalled();
        expect(calledMutations()).toContainEqual(["accountDeletion:recordCredentialOnly", { resumeSecret: "secret" }]);
    });

    it("notes whose deletion completed, before it forgets there was one", async () => {
        const phone = migratedDatabase();
        await Effect.runPromise(openProfileRegistry(phone));
        vi.mocked(getItemAsync).mockResolvedValue(
            JSON.stringify({
                provider: "password",
                providerSubject: "ana@example.com",
                receiptChallenge: "challenge",
                resumeSecret: "secret",
                userId: "ana",
            })
        );
        vi.mocked(deleteItemAsync).mockRejectedValueOnce(new Error("the app closed"));

        await Effect.runPromise(run().pipe(Effect.exit));

        await expect(Effect.runPromise(Meta.get(phone, "deletedAccounts"))).resolves.toStrictEqual(["ana"]);
    });

    it.each([
        { leaves: null, who: "ana" },
        { leaves: "ben", who: "ben" },
    ])("signs out only the deleted account when its deletion ends: $who", async ({ leaves, who }) => {
        await Effect.runPromise(openProfileRegistry(migratedDatabase()));
        vi.mocked(getItemAsync).mockResolvedValue(
            JSON.stringify({
                provider: "password",
                providerSubject: "ana@example.com",
                receiptChallenge: "challenge",
                resumeSecret: "secret",
                userId: "ana",
            })
        );
        signedIn.as = who;

        await Effect.runPromise(run());

        expect(signedIn.as).toBe(leaves);
    });

    it("fails closed when a cloud marker has no usable resume secret", async () => {
        vi.mocked(getItemAsync).mockResolvedValue(null);

        const failure = await Effect.runPromise(run({ required: true }).pipe(Effect.flip));
        expect(failure.message).toContain("requires reauthentication");
        expect(cloudMocks().cloudMutation).not.toHaveBeenCalled();
    });

    it("maps an expired deletion job to reauthentication without advancing device cleanup", async () => {
        const { cloudMutation, cloudQuery } = cloudMocks();
        cloudQuery.mockReset();
        cloudQuery.mockReturnValue(Effect.succeed(null));

        const failure = await Effect.runPromise(run({ required: true }).pipe(Effect.flip));
        expect(failure.message).toContain("requires reauthentication");
        expect(cloudMutation).not.toHaveBeenCalled();
    });
});

describe("resumePersistedCloudDeletion with no cloud configured", () => {
    beforeEach(() => {
        vi.spyOn(cloudMocks(), "convex", "get").mockReturnValue(null);
    });

    afterEach(() => {
        vi.restoreAllMocks();
    });

    it("fails closed when the resume is required", async () => {
        const failure = await Effect.runPromise(run({ required: true }).pipe(Effect.flip));
        expect(failure.message).toContain("requires reauthentication");
    });

    it("reports nothing resumed otherwise", async () => {
        await expect(Effect.runPromise(run())).resolves.toBe(false);
    });
});
