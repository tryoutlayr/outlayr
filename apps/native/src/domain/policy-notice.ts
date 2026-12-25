import type { PolicyNotice } from "@outlayr/backend/confect/legal";
import { seenThrough } from "@outlayr/backend/confect/lib/policyNotices";

type Seen = Readonly<Record<PolicyNotice["document"], number>>;

const DAY_MS = 86_400_000;

// Devices installed on the same UTC day can share a query. Only pendingNotices uses the exact install time.
export function noticeQuerySeen(seen: Seen): Seen {
    return {
        privacy: Math.floor(seen.privacy / DAY_MS) * DAY_MS,
        terms: Math.floor(seen.terms / DAY_MS) * DAY_MS,
    };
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

export function pendingNotices(notices: readonly PolicyNotice[], seenAt: Seen): PolicyNotice[] {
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
