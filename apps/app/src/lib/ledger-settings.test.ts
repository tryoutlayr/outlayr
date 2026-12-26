import { DbClient } from "@tanstack/react-db";
import { expect, it } from "vite-plus/test";

import { ledgerDependencies } from "./db";
import { ledgerCollections, openTable, preloadLedger } from "./ledger-db";
import { claimHomeZone, writeSettings } from "./ledger-settings";
import type { PulledRow } from "./ledger-sync";
import type { LedgerPusher } from "./ledger-write";
import { fakeConvex, pulled } from "./test-convex";

const stored = pulled("appMeta", "showCents", 1, { fields: { value: "true" } });

const ledgerWith = (push: LedgerPusher["mutation"]) =>
    new DbClient(ledgerDependencies(fakeConvex({ push, rows: [stored] })));

const showCents = (db: DbClient) => openTable(db, ledgerCollections.appMeta).get("showCents")?.value;

it("pushes a setting as the appMeta row native writes", async () => {
    const pushes: unknown[] = [];
    const db = ledgerWith((_, args) => {
        pushes.push(args.rows);
        return Promise.resolve({ accepted: 1, nextSeq: 2, skipped: 0, superseded: 0 });
    });
    await preloadLedger(db);

    await writeSettings(db, { showCents: "false" });

    expect(pushes).toStrictEqual([
        [
            {
                deletedAt: null,
                fields: { value: "false" },
                localId: "showCents",
                table: "appMeta",
                updatedAt: expect.any(Number),
            },
        ],
    ]);
});

it("puts a refused setting back and says so", async () => {
    const db = ledgerWith(() => Promise.reject(new Error("Pro is required")));
    await preloadLedger(db);

    const write = writeSettings(db, { showCents: "false" });
    expect(showCents(db)).toBe("false");

    await expect(write).rejects.toThrow("Pro is required");
    expect(showCents(db)).toBe("true");
});

it("pushes several settings as one commit", async () => {
    const pushes: unknown[] = [];
    const db = ledgerWith((_, args) => {
        pushes.push(args.rows);
        return Promise.resolve({ accepted: args.rows.length, nextSeq: 2, skipped: 0, superseded: 0 });
    });
    await preloadLedger(db);

    await writeSettings(db, { currency: "EUR", showCents: "false" });

    expect(pushes).toHaveLength(1);
    expect(pushes[0]).toHaveLength(2);
});

const pushesTo = (rows: PulledRow[]) => {
    const pushes: unknown[] = [];
    const db = new DbClient(
        ledgerDependencies(
            fakeConvex({
                push: (_, args) => {
                    pushes.push(args.rows);
                    return Promise.resolve({ accepted: args.rows.length, nextSeq: 2, skipped: 0, superseded: 0 });
                },
                rows,
            })
        )
    );
    return { db, pushes };
};

it.each(["timeZone", "homeTimeZone"])("leaves a ledger whose %s is set on its zone", async (key) => {
    const { db, pushes } = pushesTo([pulled("appMeta", key, 1, { fields: { value: "America/Caracas" } })]);
    await preloadLedger(db);

    await claimHomeZone(db, "Asia/Tokyo");

    expect(pushes).toStrictEqual([]);
    expect(openTable(db, ledgerCollections.appMeta).get(key)?.value).toBe("America/Caracas");
});

it("names the browser's zone as home on a ledger no device has named one for", async () => {
    const { db, pushes } = pushesTo([stored]);
    await preloadLedger(db);

    await claimHomeZone(db, "Asia/Tokyo");

    expect(pushes).toStrictEqual([
        [expect.objectContaining({ fields: { value: "Asia/Tokyo" }, localId: "homeTimeZone", table: "appMeta" })],
    ]);
});
