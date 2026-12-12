const VERSION = /^\d+\.\d+\.\d+$/;

function parts(version: string): readonly number[] | null {
    if (!VERSION.test(version)) {
        return null;
    }
    return version.split(".").map(Number);
}

/** Fail open: a version we cannot parse never locks anyone out. */
export function isBelowVersion(current: string, minimum: string): boolean {
    const have = parts(current);
    const floor = parts(minimum);
    if (have === null || floor === null) {
        return false;
    }
    for (const [index, part] of floor.entries()) {
        const mine = have[index] ?? 0;
        if (mine !== part) {
            return mine < part;
        }
    }
    return false;
}
