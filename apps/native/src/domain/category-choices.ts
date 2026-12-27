import type { Category, CategoryWithChildren } from "@/data/categories-core";

const CRUMB = " › ";

export interface CategoryChoice {
    category: Category;
    label: string;
}

// A row of pills has no disclosure, so a child states its holder inline: two leaves called "Coffee" would otherwise
// be the same pill twice.
export function flattenCategories(categories: readonly CategoryWithChildren[]): CategoryChoice[] {
    return categories.flatMap((parent) => [
        { category: parent, label: parent.name ?? "" },
        ...parent.children.map((child) => ({
            category: child,
            label: `${parent.name ?? ""}${CRUMB}${child.name ?? ""}`,
        })),
    ]);
}

/** The most used, topped up in the ledger's order. The chosen one is always among them, or the step would hide it. */
export function quickChoices(
    choices: readonly CategoryChoice[],
    frequentIds: readonly string[],
    selectedId: string | null,
    limit: number
): CategoryChoice[] {
    const byId = new Map(choices.map((choice) => [choice.category.id, choice]));
    const used = frequentIds.map((id) => byId.get(id)).filter((choice) => choice !== undefined);
    const quick = [...new Set([...used, ...choices])].slice(0, limit);
    const selected = selectedId === null ? undefined : byId.get(selectedId);
    return selected === undefined || quick.includes(selected) ? quick : [selected, ...quick.slice(0, -1)];
}
