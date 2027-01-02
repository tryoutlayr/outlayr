import { RegistryContext } from "@effect/atom-react/RegistryContext";
import { use } from "react";

import { useAppSettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useCategoriesByNamespace } from "@/data/categories";
import { presetLabel, presetsNotAdded } from "@/data/categories-core";
import type { Category, CategoryWithChildren, SuggestedCategoryPreset } from "@/data/categories-core";
import { useDeferredDelete } from "@/data/use-deferred-delete";
import { useInsights } from "@/data/use-insights";
import { useNow } from "@/data/use-now";
import { categoryMonthTotals } from "@/domain/category-month";
import { useTranslation } from "@/i18n/context";
import { usePageRouter } from "@/navigation/page-router";
import { addSuggestedCategoryCommand } from "@/state/categories-commands";
import { pointAtAddedCategory } from "@/state/category-added";
import { setBoolSettingCommand } from "@/state/settings-commands";
import { fireAtomCommand } from "@/state/use-atom-action";
import { useAtomCommand } from "@/state/use-atom-command";

/** A deleted parent's children are re-parented to the top level, so promote them here. */
function pendingRemoved(parents: CategoryWithChildren[], pendingId: string | null): CategoryWithChildren[] {
    if (pendingId === null) {
        return parents;
    }
    return parents.flatMap((parent) => {
        if (parent.id === pendingId) {
            return parent.children.map((child) => ({ ...child, children: [] }));
        }
        if (!parent.children.some((child) => child.id === pendingId)) {
            return [parent];
        }
        return [{ ...parent, children: parent.children.filter((child) => child.id !== pendingId) }];
    });
}

export function useCategoryList(income: boolean) {
    const db = useDatabase();
    const registry = use(RegistryContext);
    const setBoolSetting = useAtomCommand(setBoolSettingCommand);
    const router = usePageRouter();
    const t = useTranslation();
    const currency = useGlobalCurrency(db);
    const showSuggestions = useAppSettings().state.get("categorySuggestions");
    const namespace = useCategoriesByNamespace(db, income);
    const { pendingId, requestDelete } = useDeferredDelete("category");
    const parents = pendingRemoved(namespace, pendingId);
    const nowMs = useNow();
    const month = useInsights(db, nowMs, "month", income ? "income" : "spent");
    const { byCategory, exact, removed, uncategorized } = categoryMonthTotals(month.rows, {
        end: month.end,
        income,
        removedId: pendingId,
        start: month.start,
    });

    const children = parents.reduce((total, parent) => total + parent.children.length, 0);
    const census = [t("categories.census.categories", { count: parents.length })];
    if (children > 0) {
        census.push(t("categories.census.subcategories", { count: children }));
    }

    return {
        addSuggested: (preset: SuggestedCategoryPreset) => {
            fireAtomCommand(
                registry,
                addSuggestedCategoryCommand,
                { db, preset: { color: preset.color, icon: preset.icon, income, name: preset.name } },
                {
                    onSuccess: (id) => {
                        if (id !== null) {
                            pointAtAddedCategory(
                                registry,
                                { id, income, parentId: null, scroll: false },
                                t("categories.a11y.added", { name: presetLabel(preset.name, t) })
                            );
                        }
                    },
                }
            );
        },
        census: census.join(" · "),
        currency,
        deleteCategory: (category: Category, hasChildren: boolean) => {
            requestDelete(category.id, {
                body: t(hasChildren ? "categories.undo.bodyWithChildren" : "categories.undo.body"),
            });
        },
        goToCreate: () => {
            router.push({
                params: { income: income ? "1" : "0" },
                pathname: "/settings/categories/create",
            });
        },
        goToEdit: (category: Category) => {
            if (category.parentId) {
                router.push({
                    params: { categoryId: category.parentId, subcategoryId: category.id },
                    pathname: "/settings/categories/[categoryId]/subcategories/[subcategoryId]",
                });
                return;
            }
            router.push({
                params: { categoryId: category.id },
                pathname: "/settings/categories/[categoryId]",
            });
        },
        goToNewChild: (parent: CategoryWithChildren) => {
            router.push({
                params: { categoryId: parent.id },
                pathname: "/settings/categories/[categoryId]/subcategories/create",
            });
        },
        goToReorder: () => {
            router.push({
                params: { income: income ? "1" : "0" },
                pathname: "/settings/categories/reorder",
            });
        },
        exact,
        parents,
        showSuggestions,
        suggestions: presetsNotAdded(
            income,
            namespace.flatMap((parent) => [parent, ...parent.children]),
            t
        ),
        toggleSuggestions: () => {
            setBoolSetting({ db, key: "categorySuggestions", value: !showSuggestions });
        },
        total: (income ? month.income : month.spent) - removed,
        totals: byCategory,
        uncategorized,
    };
}
