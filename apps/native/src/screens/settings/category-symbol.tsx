import { Stack } from "expo-router";

import { CATEGORY_TABS, IdentityPickerHost } from "@/components/identity-picker-content";
import { useIdentityDraft } from "@/contexts/identity-draft-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useCategoriesByNamespace } from "@/data/categories";
import type { CategoryWithChildren } from "@/data/categories-core";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";

function colorsInUse(tree: readonly CategoryWithChildren[], editId: string | null): string[] {
    const set = new Set<string>();
    for (const node of tree) {
        for (const category of [node, ...node.children]) {
            if (category.id === editId) {
                continue;
            }
            if (category.color) {
                set.add(category.color);
            }
        }
    }
    return [...set];
}

export function CategorySymbol({
    editId,
    income,
    isSubcategory,
}: {
    editId: string | null;
    income: boolean;
    isSubcategory: boolean;
}) {
    const db = useDatabase();
    const { draft, setDraft } = useIdentityDraft();
    const router = usePageRouter();
    const t = useTranslation();

    const expenseTree = useCategoriesByNamespace(db, false);
    const usedColors = colorsInUse(expenseTree, editId);

    // Income categories take green and subcategories their parent's colour, so neither offers the palette.
    const palette = !(income || isSubcategory);
    const title = t(palette ? "transaction.identity.hero.chooseIcon" : "transaction.identity.changeIcon");

    return (
        <>
            <Stack.Screen.Title>{title}</Stack.Screen.Title>
            <IdentityPickerHost
                onChange={setDraft}
                onDone={() => router.back()}
                showsColorRail={palette}
                tabs={CATEGORY_TABS}
                title={title}
                usedColors={usedColors}
                value={draft}
            />
        </>
    );
}
