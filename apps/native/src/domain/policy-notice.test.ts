import type { PolicyNotice } from "@outlayr/backend/confect/legal";
import { noticesSince } from "@outlayr/backend/confect/lib/policyNotices";
import { expect, test } from "vite-plus/test";

import { noticeQuerySeen, pendingNotices } from "./policy-notice";

function pendingAfterQuery(notices: readonly PolicyNotice[], seen: Parameters<typeof pendingNotices>[1]) {
    const filtered = noticesSince(notices, noticeQuerySeen(seen));
    const pending = pendingNotices(filtered, seen);
    expect(pending).toStrictEqual(pendingNotices(notices, seen));
    return pending;
}

const notice = (
    effectiveAtMs: number,
    document: PolicyNotice["document"] = "privacy",
    postedAtMs = effectiveAtMs
): PolicyNotice => ({
    changes: { de: [], en: [], es: [], fr: [], pt: [] },
    document,
    effectiveAtMs,
    postedAtMs,
});

const change = (label: string) => ({
    changes: { de: [{ label }], en: [{ label }], es: [{ label }], fr: [{ label }], pt: [{ label }] },
});

test("merges every unseen day into one notice per document, dated by its newest change", () => {
    const november = { ...notice(Date.UTC(2026, 10, 2)), ...change("Notion") };
    const december = { ...notice(Date.UTC(2026, 11, 1)), ...change("Invites") };
    const terms = { ...notice(Date.UTC(2026, 10, 3), "terms"), ...change("Plans") };

    const pending = pendingAfterQuery([november, terms, december], { privacy: 0, terms: 0 });

    expect(pending.map(({ document, effectiveAtMs }) => [document, effectiveAtMs])).toStrictEqual([
        ["privacy", december.effectiveAtMs],
        ["terms", terms.effectiveAtMs],
    ]);
    expect(pending[0]?.changes.en.map(({ label }) => label)).toStrictEqual(["Invites", "Notion"]);
    expect(
        pendingAfterQuery([november, terms, december], { privacy: november.effectiveAtMs, terms: terms.effectiveAtMs })
    ).toStrictEqual([december]);
    expect(
        pendingAfterQuery([november, terms, december], { privacy: december.effectiveAtMs, terms: terms.effectiveAtMs })
    ).toStrictEqual([]);
});

test("a change repeated on a later day shows once, in its newest wording", () => {
    const older = {
        ...notice(Date.UTC(2026, 10, 2)),
        changes: { de: [], en: [{ detail: "old", label: "Invites" }], es: [], fr: [], pt: [] },
    };
    const newer = {
        ...notice(Date.UTC(2026, 10, 4)),
        changes: { de: [], en: [{ detail: "new", label: "Invites" }], es: [], fr: [], pt: [] },
    };

    expect(pendingAfterQuery([older, newer], { privacy: 0, terms: 0 })[0]?.changes.en).toStrictEqual([
        { detail: "new", label: "Invites" },
    ]);
});

test("still shows notices dated after Nov 2 to someone who acknowledged the retired Nov 16 notice", () => {
    const moved = notice(Date.UTC(2026, 10, 3));
    const latest = notice(Date.UTC(2026, 10, 8));
    const notices = [notice(Date.UTC(2026, 10, 2)), moved, latest];
    const retiredMs = Date.UTC(2026, 10, 16);

    expect(pendingAfterQuery(notices, { privacy: retiredMs, terms: retiredMs })).toStrictEqual([latest]);
});

test("a real notice dated Nov 16 stays acknowledged", () => {
    const november16 = notice(Date.UTC(2026, 10, 16));
    const notices = [notice(Date.UTC(2026, 10, 3)), november16];

    expect(pendingAfterQuery(notices, { privacy: november16.effectiveAtMs, terms: 0 })).toStrictEqual([]);
});

test("a new install skips notices posted before it, even ones that take effect later", () => {
    const installedAtMs = Date.UTC(2026, 10, 13, 15);
    const postedBefore = notice(Date.UTC(2027, 0, 1), "privacy", Date.UTC(2026, 10, 9));
    const postedAfter = notice(Date.UTC(2027, 0, 1), "terms", Date.UTC(2026, 10, 20));

    expect(
        pendingAfterQuery([postedBefore, postedAfter], { privacy: installedAtMs, terms: installedAtMs })
    ).toStrictEqual([postedAfter]);
});

test("someone who tapped Got it on a future notice still sees one posted before that date", () => {
    const january = notice(Date.UTC(2027, 0, 1), "privacy", Date.UTC(2026, 10, 9));
    const february = notice(Date.UTC(2027, 1, 1), "privacy", Date.UTC(2026, 11, 1));

    expect(pendingAfterQuery([january, february], { privacy: january.effectiveAtMs, terms: 0 })).toStrictEqual([
        february,
    ]);
});

test("someone who saw the January email promise sees its replacement without repeating earlier changes", () => {
    const earlier = notice(Date.UTC(2026, 11, 12));
    const correction = notice(Date.UTC(2026, 11, 14));

    expect(pendingAfterQuery([earlier, correction], { privacy: Date.UTC(2027, 0, 15), terms: 0 })).toStrictEqual([
        correction,
    ]);
});

test("retirement is per document even when the other document has a real notice on the retired date", () => {
    const retired = Date.UTC(2027, 0, 15);
    const replacement = notice(Date.UTC(2026, 11, 12));
    const correction = notice(Date.UTC(2026, 11, 14), "privacy", Date.UTC(2026, 11, 10));
    const terms = notice(retired, "terms");

    expect(pendingAfterQuery([replacement, correction, terms], { privacy: retired, terms: retired })).toStrictEqual([
        correction,
    ]);
});

test("keeps every exact match and filters privacy and terms independently on the same day", () => {
    const day = Date.UTC(2026, 11, 16);
    const end = day + 86_399_999;
    const first = { ...notice(end), ...change("First") };
    const second = { ...notice(end), ...change("Second") };
    const terms = notice(day, "terms");
    const future = notice(day + 86_400_000, "privacy", day - 1);
    const catalog = [notice(day - 1), first, second, terms, future];
    const seen = { privacy: end, terms: day - 1 };

    expect(noticesSince(catalog, seen)).toStrictEqual([first, second, terms, future]);
    expect(pendingAfterQuery(catalog, seen)).toStrictEqual([future, terms]);
    const installed = pendingAfterQuery(catalog, { privacy: day + 1, terms: day });
    expect(installed[0]?.changes.en).toStrictEqual([{ label: "First" }, { label: "Second" }]);
});
