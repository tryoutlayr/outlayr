import type { CanonicalCategoryName } from "@outlayr/money/contract";

const BY_HOUR: readonly { presets: readonly CanonicalCategoryName<"expense">[]; until: number }[] = [
    { presets: ["Transport"], until: 5 },
    { presets: ["Coffee", "Dining Out"], until: 11 },
    { presets: ["Dining Out"], until: 15 },
    { presets: ["Groceries"], until: 18 },
    { presets: ["Dining Out"], until: 22 },
    { presets: ["Transport"], until: 24 },
];

export function firstEntryCategory<C extends { preset: string | null }>(
    categories: readonly C[],
    hour: number
): C | null {
    const presets = BY_HOUR.find((window) => hour < window.until)?.presets ?? [];
    for (const preset of presets) {
        const match = categories.find((category) => category.preset === preset);
        if (match) {
            return match;
        }
    }
    return categories[0] ?? null;
}

const SHORTCUTS = 2;

const COMMON: readonly CanonicalCategoryName<"expense">[] = ["Groceries", "Transport"];

/** What they chose to watch comes first, then the hour's suggestion, then what anyone pays for. */
export function firstEntryShortcuts<C extends { id: string; preset: string | null }>(
    categories: readonly C[],
    hour: number,
    watched: readonly string[]
): C[] {
    const ranked = [
        ...watched.map((id) => categories.find((category) => category.id === id)),
        firstEntryCategory(categories, hour),
        ...COMMON.map((preset) => categories.find((category) => category.preset === preset)),
        ...categories,
    ].filter((category) => category !== undefined && category !== null);
    return [...new Set(ranked)].slice(0, SHORTCUTS);
}
