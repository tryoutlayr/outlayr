import { api } from "@outlayr/backend/convex/_generated/api";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import type { ToastSurface } from "@/components/dashboard/shell/ledger-committer";
import {
    categoryPush,
    deletedPlans,
    deletionRows,
    editedCategory,
    newCategory,
    reorderedCategories,
} from "@/lib/category-writes";
import type { CategoryDraft, PlanRow } from "@/lib/category-writes";
import { convexClient } from "@/lib/convex";
import { currentProfileId, profileArgs } from "@/lib/profile";
import { answerOrThrow } from "@/lib/sync-answer";

import { categoryDeleteCheck } from "./model";
import type { Category } from "./model";

export type RemoveOutcome = "changed" | "deleted" | "gone" | "last" | "linked";

export const settingsNotices: ToastSurface = { holdMs: 10_000 };

async function budgetPlansOf(categoryId: string) {
    const plans: PlanRow[] = [];
    const scope = profileArgs(currentProfileId());
    let cursor = 0;
    let more = true;
    while (more) {
        // oxlint-disable-next-line no-await-in-loop -- each page starts at the previous page's cursor.
        const answer = await convexClient().query(api.sync.pullSinceV2, { cursor, tables: ["budgetPlans"], ...scope });
        const page = answerOrThrow(answer);
        for (const row of page.rows) {
            if (row.deletedAt === null && row.fields.categoryId === categoryId) {
                plans.push({
                    fields: {
                        amount: row.fields.amount,
                        categoryId,
                        currency: row.fields.currency,
                        month: row.fields.month,
                    },
                    localId: row.localId,
                    restoredAt: row.restoredAt,
                });
            }
        }
        ({ cursor } = page);
        more = page.hasMore;
    }
    return plans;
}

let flushHeldDelete: (() => void) | null = null;

export function useCategoryWrites() {
    const committer = useLedgerCommitter(settingsNotices);
    const { ledger } = useDashboard();
    const copy = useIntlayer("dashboard-categories");
    const rows = ledger.books.categories;

    const add = (draft: CategoryDraft, quiet = false) => {
        const made = newCategory(rows, draft, crypto.randomUUID(), Date.now());
        const done = committer.commit([categoryPush(made)], quiet ? {} : { failed: copy.failed.value });
        return { done, id: made.localId };
    };

    const update = (doc: Category, draft: CategoryDraft, quiet = false) =>
        committer.commit(
            [categoryPush(editedCategory(rows, doc, draft, Date.now()))],
            quiet ? {} : { failed: copy.failed.value }
        );

    const reorder = (orderedIds: readonly string[]) => {
        const scope = rows.find((row) => row.localId === orderedIds[0]);
        if (!scope) {
            return null;
        }
        const changed = reorderedCategories(committer.current().books.categories, scope, orderedIds, Date.now());
        if (!changed) {
            return null;
        }
        if (changed.length === 0) {
            return Promise.resolve(true);
        }
        return committer.commit(changed, {});
    };

    /** Deletes only what `stamp` described, and never a category with entries filed under it. */
    const remove = (id: string, stamp: string): RemoveOutcome => {
        flushHeldDelete?.();
        const check = categoryDeleteCheck(committer.current().books, id);
        if (!check) {
            return "gone";
        }
        if (check.last) {
            return "last";
        }
        if (check.linked > 0) {
            return "linked";
        }
        if (check.stamp !== stamp) {
            return "changed";
        }
        const { deletion } = check;
        const now = Date.now();
        const notice: Parameters<typeof committer.commitWithUndo>[1] = {
            failed: copy.deleteFailed.value,
            text: copy.deleted.value,
        };
        if (deletion.children.length > 0) {
            notice.detail = copy.childrenMoved.value;
        }
        const held = committer.commitWithUndo(deletionRows(deletion, [], now), notice);
        flushHeldDelete = () => {
            void held.flush();
        };
        const settle = async () => {
            const found = await budgetPlansOf(id).catch(() => null);
            const plans = found === null ? null : deletedPlans(found, now);
            if (plans === null) {
                held.undo();
                committer.notify({ failed: true, text: copy.deleteFailed.value });
                return;
            }
            const joined = plans.length === 0 || held.add(plans);
            const outcome = await held.settled;
            if (outcome.status === "saved" && !joined) {
                await committer.commit(plans, { failed: copy.deleteFailed.value });
            }
        };
        void settle();
        return "deleted";
    };

    return { add, remove, reorder, update };
}
