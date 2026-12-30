import * as Effect from "effect/Effect";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import type { Database } from "@/db/client";
import { transactionalDatabase } from "@/db/test-database";

import { Meta } from "./app-meta-core";
import { offerSyncNotice, withSyncNoticeAnswered } from "./sync-notice";
import { enableSyncForAccount, resetSyncForAccountSwitch, setSyncEnabled } from "./sync-outbox-core";

const run = Effect.runPromise;

describe("sync is off notice", () => {
    let db: Database;
    const notices = () => Meta.getSync(db, "syncOffNotice");

    beforeEach(() => {
        db = transactionalDatabase();
    });

    it("never asks an account that turned sync off by hand, even after another account used the phone", async () => {
        await run(enableSyncForAccount(db, "ana"));
        await run(withSyncNoticeAnswered(db, "ana", setSyncEnabled(db, false)));
        await run(resetSyncForAccountSwitch(db));

        await run(offerSyncNotice(db, "ana"));
        await run(offerSyncNotice(db, "bea"));

        expect(notices()).toStrictEqual({ ana: "answered", bea: "offered" });
    });

    it("keeps asking, with sync still off, when turning it on failed", async () => {
        await run(offerSyncNotice(db, "ana"));
        const failing = setSyncEnabled(db, true).pipe(Effect.andThen(Effect.fail("disk full")));

        await run(Effect.exit(withSyncNoticeAnswered(db, "ana", failing)));

        expect(notices()).toStrictEqual({ ana: "offered" });
        expect(Meta.getSync(db, "syncEnabled")).toBe(false);
    });

    it("does not ask while sync is on, which a screen behind a write can miss", async () => {
        await run(enableSyncForAccount(db, "ana"));

        await run(offerSyncNotice(db, "ana"));

        expect(notices()).toStrictEqual({});
    });
});
