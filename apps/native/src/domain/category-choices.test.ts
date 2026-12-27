import { describe, expect, it } from "vite-plus/test";

import type { CategoryWithChildren } from "@/data/categories-core";

import { flattenCategories, quickChoices } from "./category-choices";

const at = new Date(0);

function category(id: string, children: CategoryWithChildren["children"] = []): CategoryWithChildren {
    return {
        children,
        color: null,
        customName: false,
        dateCreated: null,
        deletedAt: null,
        emoji: null,
        icon: null,
        id,
        income: false,
        name: id,
        parentId: null,
        preset: null,
        sortOrder: 0,
        updatedAt: at,
    };
}

const choices = flattenCategories([category("food", [category("cafes")]), category("home"), category("pets")]);

function quickIds(frequent: string[], selected: string | null, limit = 3) {
    return quickChoices(choices, frequent, selected, limit).map((choice) => choice.category.id);
}

describe("quickChoices", () => {
    it("tops the most used up from the ledger's order without repeating one", () => {
        expect(quickIds(["pets"], null)).toStrictEqual(["pets", "food", "cafes"]);
    });

    it("skips a used category that has since been deleted", () => {
        expect(quickIds(["gone", "home"], null, 2)).toStrictEqual(["home", "food"]);
    });

    it("keeps a rarely used category on screen while it is the chosen one", () => {
        expect(quickIds(["pets", "home", "food"], "cafes")).toStrictEqual(["cafes", "pets", "home"]);
    });
});
