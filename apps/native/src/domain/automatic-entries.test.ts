import { expect, test } from "vite-plus/test";

import { autologMonthKey } from "./autolog-cap";
import {
    acknowledgeEntries,
    currentEntries,
    entryBatch,
    migrateEntries,
    queueEntry,
    switchEntries,
} from "./automatic-entries";

const startsAt = Date.parse("2026-12-01T00:00:00+14:00");
const resetsAt = Date.parse("2027-01-01T00:00:00+14:00");
const now = Date.parse("2026-12-20T12:00:00Z");
const snapshot = { startsAt, resetsAt, timeZone: "Pacific/Kiritimati", used: 4 };
const fresh = migrateEntries(null, {}, now);

test("counts the legacy overlap once, but adds concurrent offline filings to the acknowledged count", () => {
    const migrated = migrateEntries("one", { [autologMonthKey(now)]: { used: 3, held: false } }, now);
    const first = queueEntry(migrated, "first", now);
    const batch = entryBatch(first.active);
    if (!batch) {
        throw new Error("Missing signed-in batch");
    }
    const second = queueEntry(first, "second", now);
    const ack = acknowledgeEntries(second, batch, snapshot);
    expect(currentEntries(ack.active, now)).toBe(5);
    expect(entryBatch(ack.active)).toStrictEqual({ accountId: "one", operations: [{ id: "second", filedAt: now }] });
    expect(acknowledgeEntries(ack, batch, snapshot)).toStrictEqual(ack);
});

test("keeps pending operations and delayed responses with their original account", () => {
    const guest = queueEntry(fresh, "guest", now);
    const first = switchEntries(guest, "first");
    const sent = entryBatch(first.active);
    if (!sent) {
        throw new Error("Missing adopted guest operation");
    }
    const second = switchEntries(switchEntries(first, null), "second");
    const after = acknowledgeEntries(second, sent, snapshot);
    expect(currentEntries(after.active, now)).toBe(0);
    expect(entryBatch(after.active)?.operations).toStrictEqual([]);
    expect(currentEntries(switchEntries(after, "first").active, now)).toBe(4);
});

test("honors the pinned date-line boundary offline, even while the device is in the prior month", () => {
    const ledger = switchEntries(fresh, "one");
    const before = acknowledgeEntries(ledger, { accountId: "one", operations: [] }, snapshot);
    const queued = queueEntry(queueEntry(before, "old", resetsAt - 1), "new", resetsAt);
    expect(currentEntries(queued.active, resetsAt - 1)).toBe(5);
    expect(currentEntries(queued.active, resetsAt)).toBe(1);
    const next = {
        startsAt: resetsAt,
        resetsAt: Date.parse("2027-02-01T00:00:00-10:00"),
        timeZone: "Pacific/Honolulu",
        used: 1,
    };
    const confirmed = acknowledgeEntries(queued, { accountId: "one", operations: [...queued.active.pending] }, next);
    const stale = acknowledgeEntries(confirmed, { accountId: "one", operations: [] }, snapshot);
    expect(currentEntries(stale.active, Date.parse("2027-01-01T00:00:00-10:00"))).toBe(1);
});
