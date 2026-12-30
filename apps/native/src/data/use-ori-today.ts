import { categoryBudgetFigures, overallBudgetFigures } from "@outlayr/money/budget-figures";
import { currencyTotals } from "@outlayr/money/currency-totals";
import { utcDateString } from "@outlayr/money/dates";
import { readStart } from "@outlayr/money/installments-by-month";
import { landingDate, RECURRING_TYPE } from "@outlayr/money/recurrence";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import { and, inArray, isNull } from "drizzle-orm";

import { useSetting } from "@/contexts/display-settings-context";
import type { Database } from "@/db/client";
import { budgets, mainBudget, transactions } from "@/db/schema";
import { foldFees } from "@/domain/day-sections";
import type { OriAbout } from "@/domain/ori-open";
import { oriToday } from "@/domain/ori-today";
import type { TodayCharge } from "@/domain/ori-today";
import { previousWeek } from "@/domain/recap-week";
import { chargesBetween, upcomingBoundary } from "@/domain/upcoming";
import { useTranslation } from "@/i18n/context";

import { useMeta } from "./app-meta";
import { expenseContributionQuery } from "./budget-spent";
import { budgetReadStart, expenseContributionsFrom } from "./budgets";
import { trimmedBudgetName } from "./budgets-core";
import { useCategoryMeta } from "./categories";
import { withoutBilledCuotas } from "./due-payments";
import { useTakesOthers } from "./entry-ownership";
import { useSchedules } from "./installment-schedules";
import { NO_READ, useLiveQuery } from "./live-query";
import { useRunwayLedger } from "./runway";
import { useParts } from "./splits";
import { transactionsWithoutDues } from "./upcoming-merge";
import { useDeferredDelete, usePendingDeletes } from "./use-deferred-delete";
import { useValuationIn } from "./use-valuation";
import { useWeekRecap } from "./use-week-recap";

export function useOriToday(db: Database, nowMs: number, about?: OriAbout) {
    const t = useTranslation();
    const now = new Date(nowMs);
    const takesOthers = useTakesOthers(db);
    const { runway, zone, accounts, scheduled, dues: forecast } = useRunwayLedger(db, nowMs);
    const firstWeekday = useSetting("firstWeekday");
    const recap = useWeekRecap(db, nowMs, previousWeek(now, firstWeekday, zone));
    const dismissals = useMeta(db, "oriTodayDismissed");
    const pending = usePendingDeletes();
    const { pendingId } = useDeferredDelete("budget");
    const categories = useCategoryMeta(db);
    const parts = useParts(db, categories);
    const main = useLiveQuery(mainBudget, () =>
        db.select().from(mainBudget).where(isNull(mainBudget.deletedAt)).limit(1)
    );
    const categoriesWithLimits = useLiveQuery(budgets, () =>
        db.select().from(budgets).where(isNull(budgets.deletedAt))
    );
    const limits = [
        ...main.map((row) => ({ ...row, main: true, categoryId: null })),
        ...categoriesWithLimits.map((row) => ({ ...row, main: false })),
    ].filter((row) => row.id !== pendingId);
    const start = Math.min(...limits.map((row) => budgetReadStart(row, now, zone)));
    const since = Number.isFinite(start) ? new Date(utcDateString(start)) : null;
    const schedules = useSchedules(db);
    const from = since && readStart(since, schedules);
    const expenses = useLiveQuery(
        transactions,
        () => (from ? expenseContributionQuery(db, now, from, pending) : NO_READ),
        [nowMs, from?.getTime(), pending],
        nowMs
    );
    const currencies = new Set(limits.map((row) => row.currency ?? runway.currency));
    const { rates } = useValuationIn(db, runway.currency, [...currencies]);
    const values = new Map(
        [...currencies].map((code) => [
            code,
            expenseContributionsFrom(expenses, { now, since }, { parts, schedules }, categories, code, rates),
        ])
    );
    const current = limits.map((row) => {
        const currency = row.currency ?? runway.currency;
        const contributions = values.get(currency) ?? [];
        const options = { displayCurrency: currency, now, rates, zone };
        const figures = row.main
            ? overallBudgetFigures(row, contributions, options)
            : categoryBudgetFigures(row, contributions, options);
        const category = row.categoryId ? categories.get(row.categoryId) : null;
        const name = trimmedBudgetName(row.name) ?? category?.name ?? t("budgets.scope.everything");
        return { ...figures, currency, id: row.id, main: row.main, name, updatedAt: row.updatedAt };
    });
    const dues = withoutBilledCuotas(forecast, zone);
    const eligible = new Set(transactionsWithoutDues(scheduled, forecast).map((row) => row.id));
    const candidates = scheduled.filter((row) => eligible.has(row.id) && row.transferId === null && !row.income);
    // The fee of a past carrier is past too, so it isn't among Runway's future rows.
    const past = candidates.filter((row) => row.date <= now).map((row) => row.id);
    const fees = useLiveQuery(
        transactions,
        () =>
            past.length === 0
                ? NO_READ
                : db
                      .select()
                      .from(transactions)
                      .where(and(inArray(transactions.feeForId, past), isNull(transactions.deletedAt))),
        [past.join(",")]
    );
    const feeOf = new Map(fees.map((row) => [row.feeForId, row]));
    const calendar = zonedCalendar(zone);
    const today = calendar.startOfDay(now);
    const payday = runway.paydays.find((day) => day > today);
    const afterTomorrow = upcomingBoundary(today, 2, zone);
    const month = upcomingBoundary(today, 31, zone);
    const end = payday && payday >= month ? upcomingBoundary(payday, 1, zone) : month;
    const folded = foldFees(candidates)
        .filter((row) => row.feeForId === null)
        .map((row) => ({ ...row, first: landingDate(row, now, zone) }));
    const charges: TodayCharge[] = chargesBetween(folded, now, today, end, zone).flatMap((row) => {
        const first =
            row.date.getTime() === row.first.getTime() &&
            (row.recurringType === RECURRING_TYPE.none || row.onceRecurring);
        if (
            row.date <= now ||
            (!first && row.date >= afterTomorrow && !(about?.kind === "charge" && row.id === about.id))
        ) {
            return [];
        }
        const fee = row.fees?.[0] ?? feeOf.get(row.id);
        const owed = fee ? [row, { ...fee, date: row.date }] : [row];
        const [total] = currencyTotals(owed, runway.currency, rates);
        if (!total) {
            return [];
        }
        const account = accounts.find((item) => item.id === row.accountId)?.name ?? null;
        const bill = {
            canEnd: row.recurringType !== RECURRING_TYPE.none && !takesOthers("row", row.id),
            date: row.date,
            id: row.id,
            updatedAt: row.updatedAt,
            feeUpdatedAt: fee?.updatedAt ?? null,
            recurringType: row.recurringType,
            recurringEndDate: row.recurringEndDate,
        };
        return [
            {
                account,
                bill,
                date: row.date,
                feeId: fee?.id ?? null,
                first,
                amount: Math.abs(total.amount),
                currency: total.currencyCode,
                name: row.note.trim() || row.categoryName || "",
            },
        ];
    });
    return oriToday({
        about,
        budgets: current,
        charges,
        dismissals,
        dues,
        firstWeekday,
        now,
        recap,
        runway,
        scheduled: scheduled.length > 0 || dues.length > 0,
        zone,
    });
}
