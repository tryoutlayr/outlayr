const DATE_STRING_LENGTH = 10;
const DAY_MS = 86_400_000;
const dayNames = new Map<number, string>();
const MAX_DAYS = 4096;

// UTC, so both rate fetchers agree across local-midnight boundaries.
export function utcDateString(epochMs: number): string {
    // Date clips fractional milliseconds toward zero, even for the instant just before the epoch.
    const key = Math.floor(Math.trunc(epochMs) / DAY_MS);
    const prior = dayNames.get(key);
    if (prior !== undefined && Math.abs(epochMs) <= 8.64e15) {
        return prior;
    }
    const value = new Date(epochMs).toISOString().slice(0, DATE_STRING_LENGTH);
    if (dayNames.size >= MAX_DAYS) {
        dayNames.clear();
    }
    dayNames.set(key, value);
    return value;
}
