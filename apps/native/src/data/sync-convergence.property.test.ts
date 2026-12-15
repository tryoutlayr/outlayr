import { compareVersions } from "@outlayr/backend/confect/lib/syncOrder";
import type { Version } from "@outlayr/backend/confect/lib/syncOrder";
import { incomingWins, valuationOf } from "@outlayr/backend/confect/lib/syncTables";
import * as fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";

import { incomingWinsLocally, pulledRowFate, restoreStamp } from "./sync-engine-core";

const parameters = {
    numRuns: Number(process.env.SYNC_MODEL_RUNS ?? 500),
    seed: Number(process.env.SYNC_MODEL_SEED ?? 42),
};

const native = ["a", "b", "c"] as const;
const devices = [...native, "web"] as const;
const entries = ["one", "two"] as const;
const keys = [...entries, "meta"] as const;
type Device = (typeof devices)[number];
type Key = (typeof keys)[number];

interface Row extends Version {
    amountUsd: number | null;
    deviceId: string;
    restoredAt: number | null;
    value: string;
}

interface Server {
    rows: Record<Key, { row: Row; seq: number }>;
    seq: number;
}

// What the server compares: `versioned` and pushFor's candidate in packages/backend/confect.
const wire = (key: Key, row: Row) => (key === "meta" ? row : { ...row, valuation: valuationOf(row) });

// Mirrors pushVerdict in packages/backend/confect/sync.impl.ts: a winner takes the next seq, and so does a stored
// row that outranks the push outright. A tie that loses is skipped.
function offer(server: Server, key: Key, row: Row) {
    const stored = server.rows[key].row;
    if (incomingWins(wire(key, row), wire(key, stored))) {
        server.seq += 1;
        server.rows[key] = { row, seq: server.seq };
    } else if (compareVersions(stored, row) > 0) {
        server.seq += 1;
        server.rows[key] = { row: stored, seq: server.seq };
    }
}

interface Replica {
    cursor: number;
    rows: Record<Key, Row>;
    pending: Set<Key>;
}

interface Op {
    action: "edit" | "delete" | "restore" | "backfill" | "push" | "pull";
    device: Device;
    key: Key;
    hold: boolean;
    step: number;
}

const skew = fc.integer({ min: -4, max: 4 });
const skews = fc.record({ a: skew, b: skew, c: skew, web: skew });
const op: fc.Arbitrary<Op> = fc.record({
    action: fc.constantFrom<Op["action"]>("edit", "edit", "delete", "restore", "backfill", "push", "pull"),
    device: fc.constantFrom(...devices),
    hold: fc.boolean(),
    key: fc.constantFrom(...keys),
    step: fc.integer({ min: 0, max: 2 }),
});
const histories = fc.array(op, { minLength: 1, maxLength: 80, size: "large" });

function simulate(offsets: Record<Device, number>, ops: readonly Op[], log: (line: string) => void = () => {}) {
    const initial: Row = {
        amountUsd: null,
        deletedAt: null,
        deviceId: "0",
        restoredAt: null,
        updatedAt: 1000,
        value: "start",
    };
    const server: Server = {
        rows: { one: { row: initial, seq: 1 }, two: { row: initial, seq: 2 }, meta: { row: initial, seq: 3 } },
        seq: 3,
    };
    const caughtUp = (): Replica => ({
        cursor: server.seq,
        pending: new Set(),
        rows: { one: initial, two: initial, meta: initial },
    });
    const replicas = { a: caughtUp(), b: caughtUp(), c: caughtUp(), web: caughtUp() };
    const held: { key: Key; row: Row }[] = [];
    const lifted: { key: Key; row: Row }[] = [];
    const lost: { key: Key; incoming: Row; local: Row }[] = [];

    function pull(device: Device) {
        const replica = replicas[device];
        const page = keys.filter((key) => server.rows[key].seq > replica.cursor);
        page.sort((a, b) => server.rows[a].seq - server.rows[b].seq);
        // writePulledRows: the cursor stops short of a row kept for an unsent write.
        let cursor = server.rows[page.at(-1) ?? "one"].seq;
        for (const key of page) {
            const { row, seq } = server.rows[key];
            const local = replica.rows[key];
            const pending = replica.pending.has(key);
            // Track the wire version for assertions. SQLite only stores the value for appMeta.
            const version = key === "meta" ? { ...local, updatedAt: null } : local;
            const fate = device === "web" ? "apply" : pulledRowFate(row, version, pending);
            if (fate === "reread") {
                cursor = Math.min(cursor, seq - 1);
            }
            if (fate !== "apply") {
                continue;
            }
            if (pending && !incomingWins(wire(key, row), wire(key, { ...local, deviceId: device }))) {
                lost.push({ key, incoming: row, local });
            }
            replica.rows[key] = row;
            replica.pending.delete(key);
        }
        if (page.length > 0) {
            replica.cursor = cursor;
        }
    }

    // canonicalize-backfill values a row in place, keeping its updatedAt, and the trigger queues it.
    function backfill(device: (typeof native)[number]) {
        const replica = replicas[device];
        for (const key of entries) {
            const row = replica.rows[key];
            if (row.deletedAt === null && row.amountUsd === null) {
                replica.rows[key] = { ...row, amountUsd: 1, deviceId: device };
                replica.pending.add(key);
            }
        }
    }

    function push(device: Device) {
        if (device === "web") {
            for (const { key, row } of held) {
                offer(server, key, row);
            }
            held.length = 0;
            pull(device);
            return;
        }
        const replica = replicas[device];
        for (const key of replica.pending) {
            offer(server, key, replica.rows[key]);
        }
        replica.pending.clear();
    }

    function transport(action: "push" | "pull" | "backfill", device: Device) {
        if (action === "push") {
            push(device);
        } else if (action === "pull") {
            pull(device);
        } else if (device !== "web") {
            backfill(device);
        }
    }

    // Devices share instants often, but one device's own actions are at least a millisecond apart.
    let time = 1995;
    const clocks: Record<Device, number> = { a: 0, b: 0, c: 0, web: 0 };
    for (const [index, { action, device, key, hold, step }] of ops.entries()) {
        time += step;
        const clock = Math.max(time + offsets[device], clocks[device] + 1);
        clocks[device] = clock;
        const label = `${device}@${clock} ${action}`;
        if (action === "push" || action === "pull" || action === "backfill") {
            log(label);
            transport(action, device);
            continue;
        }
        const replica = replicas[device];
        const overlay = device === "web" ? held.findLast((edit) => edit.key === key) : undefined;
        // Recently Deleted reads tombstones separately from the live web collection.
        const local =
            device === "web" && action === "restore" ? server.rows[key].row : (overlay?.row ?? replica.rows[key]);
        if ((key === "meta" && action !== "edit") || (action === "restore") !== (local.deletedAt !== null)) {
            continue;
        }
        // Web nextRow advances past the row's clock. Native stamps a setting with its outbox entry's enqueuedAt.
        const updatedAt = device === "web" && key !== "meta" ? Math.max(clock, local.updatedAt + 1) : clock;
        const row = { ...local, deviceId: device, updatedAt };
        if (action === "edit") {
            row.value = `v${index + 1}`;
            // The web always has rates. A device offline from them writes the row unvalued.
            row.amountUsd = device === "web" || hold ? 1 : null;
        } else if (action === "delete") {
            row.deletedAt = clock;
        } else {
            lifted.push({ key, row: local });
            row.deletedAt = null;
            row.restoredAt = restoreStamp(
                {
                    deletedAt: local.deletedAt === null ? null : new Date(local.deletedAt),
                    restoredAt: local.restoredAt === null ? null : new Date(local.restoredAt),
                },
                new Date(clock)
            ).getTime();
        }
        const deferred = device === "web" && hold && key !== "meta" && action !== "restore";
        log(`${label} ${key}=${row.value} updatedAt=${updatedAt}${deferred ? " held" : ""}`);
        if (device === "web") {
            if (deferred) {
                held.push({ key, row });
            } else {
                offer(server, key, row);
                pull(device);
            }
        } else {
            replica.rows[key] = row;
            replica.pending.delete(key);
            replica.pending.add(key);
        }
    }

    for (let round = 0; round < 10; round += 1) {
        for (const device of native) {
            backfill(device);
        }
        if (
            held.length === 0 &&
            devices.every((device) => replicas[device].pending.size === 0 && replicas[device].cursor === server.seq)
        ) {
            return { server, replicas, lost, lifted };
        }
        for (const device of devices) {
            push(device);
            pull(device);
        }
    }
    throw new Error("Sync did not quiesce in ten rounds");
}

function checkModel(check: (result: ReturnType<typeof simulate>) => void) {
    fc.assert(
        fc.property(skews, histories, fc.context(), (offsets, ops, trace) => {
            check(simulate(offsets, ops, (line) => trace.log(line)));
        }),
        parameters
    );
}

// Writer identity is only on the wire. Concurrent identical deletes are equal in SQLite.
function localEntry({ amountUsd, deletedAt, restoredAt, updatedAt, value }: Row) {
    return { amountUsd, deletedAt, restoredAt, updatedAt, value };
}

describe("sync after quiescence", () => {
    it("converges on the server's version and value on web", () => {
        checkModel(({ replicas, server }) => {
            for (const key of keys) {
                expect(replicas.web.rows[key]).toStrictEqual(server.rows[key].row);
            }
        });
    });

    it("converges on the server's appMeta value on native", () => {
        checkModel(({ replicas, server }) => {
            for (const device of native) {
                expect(replicas[device].rows.meta.value).toBe(server.rows.meta.row.value);
            }
        });
    });

    it("converges on the server's entry versions and values on native", () => {
        checkModel(({ replicas, server }) => {
            for (const device of native) {
                for (const key of entries) {
                    expect(localEntry(replicas[device].rows[key])).toStrictEqual(localEntry(server.rows[key].row));
                }
            }
        });
    });

    // Shrunk counterexamples: each left one replica stuck before a kept tie was read again and an outright loser
    // was handed its winner.
    it.each([
        {
            name: "an edit tied with the web's, held through a pull that served the web's",
            offsets: { a: 0, b: 0, c: 0, web: 0 },
            ops: [
                { action: "edit", device: "web", hold: false, key: "one", step: 0 },
                { action: "edit", device: "b", hold: false, key: "one", step: 0 },
                { action: "pull", device: "b", hold: false, key: "one", step: 0 },
            ],
        },
        {
            name: "a setting edited on a clock behind the web edit it already read",
            offsets: { a: -5, b: 0, c: 0, web: 0 },
            ops: [
                { action: "edit", device: "web", hold: false, key: "meta", step: 0 },
                { action: "pull", device: "a", hold: false, key: "one", step: 0 },
                { action: "edit", device: "a", hold: false, key: "meta", step: 0 },
            ],
        },
    ] satisfies { name: string; offsets: Record<Device, number>; ops: Op[] }[])(
        "converges after $name",
        ({ offsets, ops }) => {
            const { replicas, server } = simulate(offsets, ops);
            for (const device of native) {
                for (const key of keys) {
                    expect(replicas[device].rows[key].value).toBe(server.rows[key].row.value);
                }
            }
        }
    );

    it("only replaces unsent edits with rows the server would prefer", () => {
        checkModel(({ lost }) => {
            expect(lost).toStrictEqual([]);
        });
    });

    it("finishes strictly past every tombstone a restore lifted", () => {
        checkModel(({ lifted, server }) => {
            for (const { key, row } of lifted) {
                expect(compareVersions(server.rows[key].row, row)).toBeGreaterThan(0);
            }
        });
    });
});

const updatedAt = fc.integer({ max: 1_000_000, min: 0 });
const stamp = fc.option(fc.integer({ max: 1_000_000, min: 0 }), { nil: null });
const plainVersion = fc.record({ deletedAt: stamp, restoredAt: fc.constant(null), updatedAt });

const applyLocally = (local: Version, incoming: Version): Version =>
    incomingWinsLocally(incoming, local, false) ? incoming : local;

describe("incomingWinsLocally", () => {
    it("reaches the same row whichever of two concurrent edits arrives first", () => {
        fc.assert(
            fc.property(plainVersion, plainVersion, plainVersion, (local, lhs, rhs) => {
                const leftFirst = applyLocally(applyLocally(local, lhs), rhs);
                const rightFirst = applyLocally(applyLocally(local, rhs), lhs);

                expect(leftFirst).toStrictEqual(rightFirst);
            }),
            parameters
        );
    });

    it("lets exactly one of two different versions win", () => {
        fc.assert(
            fc.property(plainVersion, plainVersion, (lhs, rhs) => {
                fc.pre(lhs.updatedAt !== rhs.updatedAt || lhs.deletedAt !== rhs.deletedAt);

                expect(incomingWinsLocally(lhs, rhs, false)).not.toBe(incomingWinsLocally(rhs, lhs, false));
            }),
            parameters
        );
    });

    it("restores past a tombstone the restore undoes", () => {
        fc.assert(
            fc.property(
                fc.integer({ max: 1_000_000, min: 0 }),
                fc.integer({ max: 1_000_000, min: 1 }),
                (deletedAt, gap) => {
                    const local = { deletedAt, restoredAt: null, updatedAt: 1_000_000 };
                    const incoming = { deletedAt: null, restoredAt: deletedAt + gap, updatedAt: 0 };

                    expect(incomingWinsLocally(incoming, local, false)).toBe(true);
                }
            ),
            parameters
        );
    });

    it("keeps a queued local meta edit instead of overwriting it", () => {
        fc.assert(
            fc.property(updatedAt, fc.boolean(), (incomingUpdatedAt, pending) => {
                const local = { deletedAt: null, restoredAt: null, updatedAt: null };
                const incoming = { deletedAt: null, restoredAt: null, updatedAt: incomingUpdatedAt };

                expect(incomingWinsLocally(incoming, local, pending)).toBe(!pending);
            }),
            parameters
        );
    });

    it("takes a newer live edit even while this device still owes the row a push", () => {
        fc.assert(
            fc.property(updatedAt, fc.integer({ max: 1_000_000, min: 1 }), (base, gap) => {
                const local = { deletedAt: null, restoredAt: null, updatedAt: base };
                const incoming = { deletedAt: null, restoredAt: null, updatedAt: base + gap };

                expect(incomingWinsLocally(incoming, local, true)).toBe(true);
            }),
            parameters
        );
    });
});
