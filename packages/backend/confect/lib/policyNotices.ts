import type { PolicyNotice } from "../legal";

// Some installs saved a planned email date when they dismissed an earlier version of the sheet.
const retiredNotices = new Map([
    [Date.UTC(2026, 10, 16), Date.UTC(2026, 10, 2)],
    [Date.UTC(2027, 0, 15), Date.UTC(2026, 11, 12)],
]);

export function seenThrough(
    notices: readonly PolicyNotice[],
    document: PolicyNotice["document"],
    seenMs: number
): number {
    const replacement = retiredNotices.get(seenMs);
    return replacement !== undefined &&
        !notices.some((notice) => notice.document === document && notice.effectiveAtMs === seenMs)
        ? replacement
        : seenMs;
}

export function noticesSince(
    notices: readonly PolicyNotice[],
    seen?: Readonly<Record<PolicyNotice["document"], number>>
): readonly PolicyNotice[] {
    if (!seen) {
        return notices;
    }
    const through = {
        privacy: seenThrough(notices, "privacy", seen.privacy),
        terms: seenThrough(notices, "terms", seen.terms),
    };
    // An exact match tells the device it acknowledged a notice rather than installing at that time.
    return notices.filter((notice) => notice.effectiveAtMs >= through[notice.document]);
}
