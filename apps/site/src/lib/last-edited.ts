const EDITORIAL = ["updated", "effective", "checked", "exports_checked", "date", "published"] as const;

type Dated = Partial<Record<(typeof EDITORIAL)[number], string>> & { createdAt: Date; updatedAt: Date };

const day = (date: Date) => date.toISOString().slice(0, 10);

// EmDash stamps updatedAt on create and on every publish, and the CMS import created every entry, so updatedAt
// only marks an edit when it falls on a later day than createdAt.
export function lastEdited(entry: Dated, now = new Date()): Date {
    const times = EDITORIAL.flatMap((field) => {
        const value = entry[field];
        return value ? [Date.parse(value)] : [];
    });
    if (times.length === 0 || day(entry.updatedAt) > day(entry.createdAt)) {
        times.push(entry.updatedAt.getTime());
    }
    return new Date(Math.min(Math.max(...times), now.getTime()));
}
