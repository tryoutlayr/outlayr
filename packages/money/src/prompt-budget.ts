export interface CategoryBranch {
    children: readonly string[];
    name: string;
}

const MAX_CATEGORY_NAMES = 200;
const MAX_ACCOUNT_NAMES = 50;
const MAX_CHILDREN_PER_BRANCH = 50;
export const MAX_NAME_LENGTH = 80;
const MAX_TOTAL_NAMES = 400;

const short = (name: string) => name.length <= MAX_NAME_LENGTH;

export function namesWithinBudget(tree: readonly CategoryBranch[], accounts: readonly string[]): boolean {
    if (tree.length > MAX_CATEGORY_NAMES || accounts.length > MAX_ACCOUNT_NAMES) {
        return false;
    }
    let total = accounts.length;
    for (const branch of tree) {
        if (!short(branch.name) || branch.children.length > MAX_CHILDREN_PER_BRANCH || !branch.children.every(short)) {
            return false;
        }
        total += 1 + branch.children.length;
    }
    return total <= MAX_TOTAL_NAMES && accounts.every(short);
}

const count = (branches: readonly CategoryBranch[]) =>
    branches.reduce((sum, branch) => sum + 1 + branch.children.length, 0);

// A truncated name would no longer resolve to the original account or category.
export function boundedPromptNames({
    accounts,
    categoryTree: tree,
}: {
    accounts: readonly string[];
    categoryTree: readonly CategoryBranch[];
}) {
    const keptAccounts = accounts.filter(short).slice(0, MAX_ACCOUNT_NAMES);
    let total = keptAccounts.length;
    const categoryTree: { children: string[]; name: string }[] = [];
    for (const branch of tree.slice(0, MAX_CATEGORY_NAMES)) {
        const room = MAX_TOTAL_NAMES - total - 1;
        if (room < 0) {
            break;
        }
        if (short(branch.name)) {
            const children = branch.children.filter(short).slice(0, Math.min(MAX_CHILDREN_PER_BRANCH, room));
            categoryTree.push({ children, name: branch.name });
            total += 1 + children.length;
        }
    }
    return {
        accounts: keptAccounts,
        accountsOmitted: keptAccounts.length < accounts.length,
        categoriesOmitted: count(categoryTree) < count(tree),
        categoryTree,
    };
}

export const foldName = (value: string) => value.trim().toLowerCase();

// Duplicate names are no match: the ledger allows them, and a draft that could land on either is not saved unasked.
export function uniqueMatch<T extends { name: string | null }>(
    candidates: readonly T[],
    name: string | null
): T | null {
    if (name === null) {
        return null;
    }
    const wanted = foldName(name);
    const matches = candidates.filter((candidate) => candidate.name !== null && foldName(candidate.name) === wanted);
    return matches.length === 1 ? (matches[0] ?? null) : null;
}
