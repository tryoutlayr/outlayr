import { editedPlan, numbered, planLayout, totalAfter } from "@outlayr/money/installment-edit";
import type { PlanEditProblem, PlanLayout } from "@outlayr/money/installment-edit";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { PlanWithStanding } from "@/data/installments-core";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

import { formatSentenceDate } from "./dates";
import { formatAmount } from "./money";

/** What saving `amount` over this layout would write, in the purchase's currency, before anything is saved. */
export function previewEdit(
    { plan, purchase, standing }: PlanWithStanding,
    amount: number,
    zone: LedgerZone,
    layout: PlanLayout = planLayout(standing.rows, zone)
) {
    const from = { amount: purchase?.amount ?? amount, currency: purchase?.currency ?? plan.currency };
    const price = totalAfter(standing.rows, from, amount, plan.currency);
    const edited = editedPlan(plan.id, standing.rows, { ...layout, price }, plan.currency, zone);
    return "problem" in edited ? edited : { schedule: numbered(edited.rows) };
}

export function planProblemText(
    t: TranslateFn,
    problem: PlanEditProblem,
    { currency, language, zone }: { currency: string; language: Language; zone: LedgerZone }
): string {
    switch (problem.kind) {
        case "all-paid": {
            return t("installments.edit.allPaid");
        }
        case "count-below-paid": {
            return t("installments.edit.countBelowPaid", { count: problem.minimum });
        }
        case "due-before-paid": {
            return t("installments.edit.dueBeforePaid", {
                date: formatSentenceDate(problem.paidUntil, language, zone),
            });
        }
        case "price-below-paid": {
            return t("installments.edit.priceBelowPaid", {
                amount: formatAmount(problem.minimum, currency, true, language),
            });
        }
        default: {
            return t("installments.edit.nothingLeft");
        }
    }
}
