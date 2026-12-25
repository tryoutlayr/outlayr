import { describe, expect, it } from "vite-plus/test";

import type { TagBooks } from "./ledger-db";
import { linkRows, tagUseCounts } from "./rule-writes";
import { docOf } from "./test-ledger";

const retired = {
    deletedAt: 500,
    localId: "link-1",
    restoredAt: null,
    tagId: "online",
    transactionId: "entry-1",
    updatedAt: 500,
};

describe("linkRows", () => {
    it("revives the retired link of a pair instead of adding a second one", () => {
        const [row, ...rest] = linkRows([retired], [{ entry: { id: "entry-1" }, tagIds: ["online"] }], 900);

        expect(rest).toHaveLength(0);
        expect(row).toMatchObject({ deletedAt: null, localId: "link-1", restoredAt: 900, updatedAt: 900 });
    });

    it("dates the revival after a deletion this clock has not reached yet", () => {
        const ahead = { ...retired, deletedAt: 2000, updatedAt: 2000 };
        const [row] = linkRows([ahead], [{ entry: { id: "entry-1" }, tagIds: ["online"] }], 900);

        expect(row).toMatchObject({ localId: "link-1", restoredAt: 2001, updatedAt: 2001 });
    });

    it("adds a fresh link for a pair never tagged", () => {
        const [row] = linkRows([retired], [{ entry: { id: "entry-2" }, tagIds: ["online"] }], 900);

        expect(row?.localId).not.toBe("link-1");
        expect(row).toMatchObject({ deletedAt: null, fields: { tagId: "online", transactionId: "entry-2" } });
    });
});

const tag = (localId: string, name: string, deletedAt: number | null = null) =>
    docOf<"tags">({
        color: null,
        deletedAt,
        deviceId: "device",
        localId,
        name,
        seq: 1,
        sortOrder: 0,
        updatedAt: 100,
        userId: "owner",
    });
const link = (localId: string, tagId: string) =>
    docOf<"transactionTags">({
        deletedAt: null,
        deviceId: "device",
        localId,
        restoredAt: null,
        seq: 1,
        tagId,
        transactionId: "entry-1",
        updatedAt: 100,
        userId: "owner",
    });

describe("tagUseCounts", () => {
    const books: TagBooks = {
        links: [
            link("l-1", "bulk"),
            { ...link("l-2", "bulk"), localId: "l-2" },
            { ...link("l-3", "home"), transactionId: "entry-2" },
            { ...link("l-4", "home"), deletedAt: 50 },
            { ...link("l-5", "gone"), transactionId: "entry-3" },
            { ...link("l-6", "home"), transactionId: "entry-gone" },
        ],
        tags: [tag("bulk", "bulk"), tag("home", "home"), tag("gone", "gone", 50)],
    };

    const transactions = [
        { deletedAt: null, localId: "entry-1" },
        { deletedAt: null, localId: "entry-2" },
        { deletedAt: null, localId: "entry-3" },
        { deletedAt: 50, localId: "entry-gone" },
    ];

    it("counts live entries, not links, and skips retired links, tags and entries", () => {
        expect(tagUseCounts(books, transactions)).toEqual(
            new Map([
                ["bulk", 1],
                ["home", 1],
            ])
        );
    });
});
