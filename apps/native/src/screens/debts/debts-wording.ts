import { isPerson } from "@outlayr/money/account-kind";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";

import type { DebtsScreenOverview, useDebtsOverview } from "@/data/debts";
import { DUE_WINDOW_DAYS } from "@/data/debts-due";
import type { UndoNotice } from "@/data/deferred-delete-registry";
import type { PayoffLine } from "@/data/payoff-plans";
import { formatDayMonth, formatSentenceDate } from "@/domain/dates";
import { daysBetween, startOfLocalDay } from "@/domain/local-day";
import { formatAmount, maskedAmount, roundToMinorUnits } from "@/domain/money";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";

type DebtListRow = DebtsScreenOverview["youOwe"][number];

interface Wording {
    zone?: LedgerZone;
    currency: string;
    language: Language;
    showCents: boolean;
    t: TranslateFn;
}

export function personDeleteNotice(t: TranslateFn, name: string): UndoNotice {
    return { body: t("debts.person.deleteBody"), title: t("debts.person.deleted", { name }) };
}

export interface DebtSubtitle {
    text: string | null;
    tone: "due" | "income" | "muted" | "overdue";
}

export function debtSubtitle(
    item: DebtListRow,
    debts: DebtsScreenOverview,
    { currency, language, showCents, t }: Wording
): DebtSubtitle {
    const otherCurrency = item.account.currency === currency ? null : item.account.currency;
    const withCurrency = (text: string) => (otherCurrency === null ? text : `${text} · ${otherCurrency}`);
    if (item.kind === "person" && item.amount !== 0) {
        const owesYou = item.balance > 0;
        return {
            text: withCurrency(t(owesYou ? "debts.person.owesYou" : "debts.person.youOwe")),
            tone: owesYou ? "income" : "muted",
        };
    }
    const orders = debts.installments.get(item.id);
    if (orders !== undefined) {
        const left = orders.open.reduce((sum, entry) => sum + entry.standing.remaining, 0);
        return {
            text: t("debts.plans.left", {
                amount: formatAmount(
                    roundToMinorUnits(left, item.account.currency),
                    item.account.currency,
                    showCents,
                    language
                ),
                count: orders.open.length,
            }),
            tone: "muted",
        };
    }
    if (item.amount < 0) {
        return { text: withCurrency(t("debts.card.inFavor")), tone: "income" };
    }
    const tone = item.id === debts.due?.next.accountId ? "due" : "muted";
    return { text: otherCurrency, tone };
}

/** The account's own-currency balance, and how far it sits from its open plans. */
export function planBalanceWording(
    item: DebtListRow,
    { planBalances }: Pick<ReturnType<typeof useDebtsOverview>, "planBalances">,
    { currency, language, showCents, t }: Wording
) {
    const balance = planBalances.get(item.id);
    if (balance === undefined) {
        return { gap: null, own: null };
    }
    const code = item.account.currency;
    const { exact, gap, owed } = balance;
    // A gap under one unit keeps its cents, or it would read as "$0".
    const amount = formatAmount(Math.abs(gap), code, showCents || Math.abs(gap) < 1, language);
    return {
        gap: gap === 0 ? null : t(gap > 0 ? "debts.plans.more" : "debts.plans.less", { amount }),
        own: code === currency || !exact ? null : formatAmount(Math.abs(owed), code, showCents, language),
    };
}

export function dueStripWording(
    due: NonNullable<DebtsScreenOverview["due"]>,
    debts: DebtsScreenOverview,
    { language, t, zone }: Pick<Wording, "language" | "t" | "zone">
) {
    const { overdue } = due.next.standing;
    const name = debts.youOwe.find((item) => item.id === due.next.accountId)?.account.name;
    return {
        overdue,
        summary: t(overdue ? "debts.due.overdue" : "debts.due.summary", {
            count: due.count,
            date: formatSentenceDate(due.next.standing.row.dueDate, language, zone),
            name: name ?? t("installments.order"),
        }),
        title: t("debts.due.title", { days: DUE_WINDOW_DAYS }),
    };
}

function planMoney(amount: number, currency: string, hidden: boolean, language: Language): string {
    return hidden ? maskedAmount(currency) : formatAmount(amount, currency, false, language);
}

// Rounded up, not to nearest: paying the amount the screen asks for must finish the debt.
function paymentMoney(amount: number, currency: string, hidden: boolean, language: Language): string {
    return hidden ? maskedAmount(currency) : formatAmount(Math.ceil(amount - 1e-6), currency, false, language);
}

export interface PayoffFacts {
    /** Null when on pace or ahead. */
    behind: string | null;
    /** What a month costs until the date, or under a month what is left by it; null once unvalued. */
    plan: string | null;
}

export function payoffFacts(
    line: PayoffLine,
    currency: string,
    hidden: boolean,
    nowMs: number,
    { language, t, zone }: Pick<Wording, "language" | "t" | "zone">
): PayoffFacts {
    const money = (amount: number) => planMoney(amount, currency, hidden, language);
    const behind = line.behind === null ? null : t("debts.plan.behind", { amount: money(line.behind) });
    if (line.pace === null) {
        return { behind, plan: null };
    }
    const date = formatSentenceDate(line.targetDate, language, zone);
    const amount = paymentMoney(line.pace.perMonth, currency, hidden, language);
    if (line.pace.monthsLeft > 0) {
        return { behind, plan: t("debts.plan.perMonth", { amount, date }) };
    }
    const days = daysBetween(startOfLocalDay(nowMs, zone), startOfLocalDay(line.targetDate.getTime(), zone));
    return {
        behind,
        plan: days > 0 ? t("debts.plan.byDays", { amount, count: days, date }) : t("debts.plan.by", { amount, date }),
    };
}

export function payoffRowWording(
    item: DebtListRow,
    line: PayoffLine | undefined,
    currency: string,
    hidden: boolean,
    nowMs: number,
    { language, t, zone }: Pick<Wording, "language" | "t" | "zone">
): { a11y: string; date: string; overdue: boolean } | { paidOff: string } | null {
    if (line === undefined) {
        return null;
    }
    if (line.endedOn !== null) {
        if (item.amount !== 0) {
            return null;
        }
        const date = formatDayMonth(line.endedOn, language);
        return { paidOff: t(isPerson(item.account) ? "debts.plan.paidBack" : "debts.plan.paidOff", { date }) };
    }
    const date = formatSentenceDate(line.targetDate, language, zone);
    const a11y =
        line.behind === null
            ? t("debts.plan.row", { date })
            : t("debts.plan.rowBehind", { amount: planMoney(line.behind, currency, hidden, language), date });
    return { a11y, date, overdue: startOfLocalDay(line.targetDate.getTime(), zone) < startOfLocalDay(nowMs, zone) };
}
