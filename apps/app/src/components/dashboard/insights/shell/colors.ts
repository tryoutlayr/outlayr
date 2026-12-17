import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Ledger } from "@/lib/dashboard-series-ledger";

const NEUTRAL = "var(--color-app-strong)";
// Even OKLCH lightness and chroma, hues 75 to 355 so a fallback never lands on the default vermilion accent,
// ordered so neighbouring categories sit far apart on the wheel.
const PALETTE = [
    "#a47732",
    "#01929a",
    "#a2699d",
    "#4d9261",
    "#7379bc",
    "#8e8231",
    "#2c8cb0",
    "#b06583",
    "#23947f",
    "#8d70b2",
    "#718b44",
    "#5283bc",
] as const;
const palettes = new WeakMap<object, (categoryId: string | null) => string>();

/** A report keeps a row's own colour when it is unique and falls back to the next palette colour when it repeats. */
export function distinctColors(colors: readonly (string | null | undefined)[]): string[] {
    const used = new Set<string>();
    return colors.map((raw, index) => {
        const own = raw?.trim() ? raw : null;
        if (own !== null && !used.has(own)) {
            used.add(own);
            return own;
        }
        for (let offset = 0; offset < PALETTE.length; offset += 1) {
            const candidate = PALETTE[(index + offset) % PALETTE.length];
            if (candidate !== undefined && !used.has(candidate)) {
                used.add(candidate);
                return candidate;
            }
        }
        return own ?? PALETTE[index % PALETTE.length] ?? "currentColor";
    });
}

/** Every ledger category in the ledger's own order, with one resolved colour shared by every view. */
export function categoryColorsOf(ledger: Pick<Ledger, "books" | "categories">) {
    const cached = palettes.get(ledger);
    if (cached !== undefined) {
        return cached;
    }
    const categories = [...ledger.categories.values()];
    const resolved = distinctColors(categories.map((category) => category.color));
    const byId = new Map(categories.map((category, index) => [category.id, resolved[index] ?? category.color]));
    const parents = new Map(ledger.books.categories.map((row) => [row.localId, row.parentId]));
    const topOf = (id: string) => {
        let current = id;
        const seen = new Set<string>();
        while (!seen.has(current)) {
            const parent = parents.get(current);
            if (parent === null || parent === undefined) {
                return current;
            }
            seen.add(current);
            current = parent;
        }
        return current;
    };
    const colorOf = (categoryId: string | null) => {
        if (categoryId === null) {
            return NEUTRAL;
        }
        const direct = byId.get(categoryId);
        if (direct !== undefined) {
            return direct;
        }
        return byId.get(topOf(categoryId)) ?? NEUTRAL;
    };
    palettes.set(ledger, colorOf);
    return colorOf;
}

export function useCategoryColors() {
    const { ledger } = useDashboard();
    return categoryColorsOf(ledger);
}
