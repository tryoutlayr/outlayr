import { pickKnown } from "./ledgerPrompt";
import type { CategoryBranch } from "./ledgerPrompt";

const MAX_CATEGORY_NAME_LENGTH = 40;

const TREE_CHILDREN_SUFFIX = /\s*\(containing [^)]*\)$/;

export function sanitizeCategoryName(name: string | null | undefined): string | null {
    const trimmed = name?.trim().replace(TREE_CHILDREN_SUFFIX, "") ?? "";
    return trimmed.length === 0 || trimmed.length > MAX_CATEGORY_NAME_LENGTH ? null : trimmed;
}

export const CATEGORY_REUSE_TEST =
    "Reuse a category only when someone reading its name alone would expect this purchase in it; being about the same thing or sharing a word is not enough (a fuel category holds only fuel, never an oil change, tyres or a repair; a car wash is not laundry; fast food is not a café; a ride across town is not travel). A category named for a whole area of life or a group of people rather than a kind of purchase (personal, family, business, shopping, other, general) is never the answer when a specific category would name the purchase: a streaming subscription, a gym, a clinic or a school do not go under personal.";

export const CATEGORY_RULES = [
    "Decide what the transaction was for before choosing a category. Look at both top-level names and children in categoryTree, even when the source is in another language.",
    CATEGORY_REUSE_TEST,
    "When one fits, copy the most specific matching name exactly into categoryName and set parentCategoryName to null. If the purpose is unclear, set both to null.",
    "When none fits, set categoryName to a short new category name. Set parentCategoryName to the top-level category it belongs to, using the same test. If needed, propose a new broader group (such as a vehicle group above car maintenance). Use null when the new category is itself a broad group.",
    "Write new category names in the language of the person's existing categories, or of their locale when they have none.",
];

export interface PlacedCategory {
    categoryName: string | null;
    isNewCategory: boolean;
    parentCategoryName: string | null;
}

export function placeCategory(
    tree: readonly CategoryBranch[],
    candidate: { categoryName: string | null | undefined; parentCategoryName: string | null | undefined }
): PlacedCategory {
    const everyName = tree.flatMap((branch) => [branch.name, ...branch.children]);
    const answered = sanitizeCategoryName(candidate.categoryName);
    const known = pickKnown(answered, everyName);
    if (answered === null || known !== null) {
        return { categoryName: known, isNewCategory: false, parentCategoryName: null };
    }
    const parent = sanitizeCategoryName(candidate.parentCategoryName);
    const topLevel = pickKnown(
        parent,
        tree.map((branch) => branch.name)
    );
    const nestsUnderChild = topLevel === null && pickKnown(parent, everyName) !== null;
    const sameAsChild = parent !== null && parent.toLowerCase() === answered.toLowerCase();
    return {
        categoryName: answered,
        isNewCategory: true,
        parentCategoryName: nestsUnderChild || sameAsChild ? null : (topLevel ?? parent),
    };
}
