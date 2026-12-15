interface EraStamps {
    deletedAt: number | null;
    restoredAt?: number | null;
}

export interface Version extends EraStamps {
    updatedAt: number;
}

// A delete or restore opens a new era, and a later era wins outright. A tombstone carrying `restoredAt` was
// deleted after that restore whatever its own clock says, so its era is never earlier.
export function era(version: EraStamps): number {
    const restoredAt = version.restoredAt ?? 0;
    return version.deletedAt === null ? restoredAt : Math.max(version.deletedAt, restoredAt);
}

/** R1 then R2 (docs/internals/convex-sync.md §4). Positive favors a, zero leaves the tie to the caller. */
export function compareVersions(a: Version, b: Version): number {
    const eraOrder = era(a) - era(b);
    if (eraOrder !== 0) {
        return eraOrder;
    }
    const aDeleted = a.deletedAt !== null;
    const bDeleted = b.deletedAt !== null;
    if (aDeleted !== bDeleted) {
        return aDeleted ? 1 : -1;
    }
    return a.updatedAt - b.updatedAt;
}
