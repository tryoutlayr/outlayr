import type { PolicyNotice } from "@outlayr/backend/confect/legal";

// Some installs saved a planned email date when they dismissed an earlier version of the sheet.
const retiredNotices = new Map([
    [Date.UTC(2026, 10, 16), Date.UTC(2026, 10, 2)],
    [Date.UTC(2027, 0, 15), Date.UTC(2026, 11, 12)],
]);

function seenThrough(notices: readonly PolicyNotice[], document: PolicyNotice["document"], seenMs: number): number {
    const replacement = retiredNotices.get(seenMs);
    return replacement !== undefined &&
        !notices.some((notice) => notice.document === document && notice.effectiveAtMs === seenMs)
        ? replacement
        : seenMs;
}

function isUnseen(notices: readonly PolicyNotice[], notice: PolicyNotice, seenMs: number): boolean {
    const through = seenThrough(notices, notice.document, seenMs);
    if (notice.effectiveAtMs <= through) {
        return false;
    }
    const acknowledged = notices.some((other) => other.document === notice.document && other.effectiveAtMs === through);
    // Otherwise `through` is the install time from bootstrap: that install agreed to every version posted before it.
    return acknowledged || notice.postedAtMs > through;
}

type Changes = PolicyNotice["changes"]["en"];

const mergeChanges = (newer: Changes, older: Changes): Changes => [
    ...newer,
    ...older.filter(({ label }) => !newer.some((change) => change.label === label)),
];

export interface PolicyNoticeDue {
    covered: boolean;
    hasPending: boolean;
    lockOpen: boolean;
    onTabs: boolean;
    updateDue: boolean;
}

/** One notice at a time, on the tabs, with nothing else taking the same screen. */
export function policyNoticeDue(due: PolicyNoticeDue): boolean {
    return due.hasPending && due.onTabs && due.lockOpen && !due.covered && !due.updateDue;
}

export function pendingNotices(
    notices: readonly PolicyNotice[],
    seenAt: Readonly<Record<PolicyNotice["document"], number>>
): PolicyNotice[] {
    const unseen = notices
        .filter((notice) => isUnseen(notices, notice, seenAt[notice.document]))
        .sort((a, b) => b.effectiveAtMs - a.effectiveAtMs);
    const merged = new Map<PolicyNotice["document"], PolicyNotice>();
    for (const notice of unseen) {
        const newer = merged.get(notice.document);
        merged.set(
            notice.document,
            newer === undefined
                ? notice
                : {
                      ...newer,
                      changes: {
                          en: mergeChanges(newer.changes.en, notice.changes.en),
                          de: mergeChanges(newer.changes.de, notice.changes.de),
                          es: mergeChanges(newer.changes.es, notice.changes.es),
                          fr: mergeChanges(newer.changes.fr, notice.changes.fr),
                          pt: mergeChanges(newer.changes.pt, notice.changes.pt),
                      },
                  }
        );
    }
    return [...merged.values()].sort((a, b) => a.document.localeCompare(b.document));
}
