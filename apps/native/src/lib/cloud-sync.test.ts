import { compactRows } from "@outlayr/backend/confect/lib/compactSync";
import { api } from "@outlayr/backend/convex/_generated/api";
import * as Effect from "effect/Effect";
import { afterEach, beforeEach, expect, test, vi } from "vite-plus/test";

import { CloudError } from "./cloud-error";
import { syncTransport } from "./cloud-sync";
import { setCloudSession } from "./convex";

const profileId = vi.fn<() => string | undefined>();
const query = vi.fn<(reference: unknown, args: unknown) => Promise<unknown>>();

vi.mock("./active-profile", () => ({ activeProfileId: () => profileId() }));

vi.mock("@/data/owed-erase", () => ({ owedErasers: () => [] }));
vi.mock("./cloud-runtime", () => ({
    cloudRuntime: { convex: { query: (reference: unknown, args: unknown) => query(reference, args) } },
}));

type Row = Parameters<typeof compactRows>[0][number];

const PROFILE = "0f8fad5b-d9cb-469f-a165-70867728950e";

function wireRow(seq: number, deletedAt: number | null = null, restoredAt: number | null = null): Row {
    return {
        deletedAt,
        deviceId: "device-1",
        fields: { accountId: "account-1", amount: seq, categoryId: null, note: null },
        localId: `transaction-${seq}`,
        restoredAt,
        seq,
        table: "transactions",
        updatedAt: 1_700_000_000_000 + seq,
    };
}

// 20 rows make `compactRows` pack, and the nulls, tombstone and restore marker must survive the round trip.
const rows = Array.from({ length: 20 }, (_, index) => {
    const seq = index + 1;
    if (seq === 5) {
        return wireRow(seq, 1_700_000_000_500);
    }
    return seq === 7 ? wireRow(seq, 1_700_000_000_700, 1_700_000_000_800) : wireRow(seq);
});

const pull = (cursor: number, limit = 1000) => Effect.runPromise(syncTransport().pull({ cursor, limit }));

const pullError = () => Effect.runPromise(Effect.flip(syncTransport().pull({ cursor: 20, limit: 1000 })));

beforeEach(() => {
    profileId.mockReset();
    profileId.mockReturnValue(undefined);
    query.mockReset();
    setCloudSession(null);
});

afterEach(() => {
    setCloudSession(null);
});

test("expands a compact page before the engine sees its rows", async () => {
    const compact = compactRows(rows, 2);
    expect(compact.packed).toBeTypeOf("string");
    expect(compact.rows).toStrictEqual([]);
    query.mockResolvedValue({ cursor: 21, hasMore: true, packed: compact.packed, rows: [] });

    await expect(pull(20)).resolves.toStrictEqual({ cursor: 21, hasMore: true, rows });
    expect(query).toHaveBeenCalledWith(api.sync.pullSinceV2, { compact: 2, cursor: 20, limit: 1000 });
});

test("passes an old plain page through with its cursor and profile scope", async () => {
    const plain = [wireRow(3), wireRow(4, 1_700_000_000_400)];
    profileId.mockReturnValue(PROFILE);
    query.mockResolvedValue({ cursor: 4, hasMore: false, rows: plain });

    const answer = await Effect.runPromise(syncTransport().pull({ cursor: 2, limit: 500, tables: ["transactions"] }));

    expect(answer).toStrictEqual({ cursor: 4, hasMore: false, rows: plain });
    expect(query).toHaveBeenCalledWith(api.sync.pullSinceV2, {
        compact: 2,
        cursor: 2,
        limit: 500,
        profileId: PROFILE,
        tables: ["transactions"],
    });
});

test("keeps a null answer as signed out, never an empty page", async () => {
    query.mockResolvedValue(null);

    await expect(pull(0)).resolves.toBeNull();
});

test("fails with CloudError when a packed page is malformed, never an empty success", async () => {
    query.mockResolvedValueOnce({ cursor: 21, hasMore: false, packed: "[]", rows: [] });
    await expect(pullError()).resolves.toBeInstanceOf(CloudError);
    query.mockResolvedValueOnce({ cursor: 21, hasMore: false, packed: "{", rows: [] });
    await expect(pullError()).resolves.toMatchObject({
        _tag: "CloudError",
        kind: "query",
        path: "sync:pullSinceV2",
    });

    query.mockResolvedValueOnce({
        cursor: 21,
        hasMore: false,
        packed: JSON.stringify([
            { columns: { amount: [1, 2] }, headers: [[1, "a", "device-1", 1, null, null]], table: "transactions" },
        ]),
        rows: [],
    });
    const failure = await pullError();
    expect(failure).toBeInstanceOf(CloudError);
    expect(failure.cause).toBeInstanceOf(Error);
});
