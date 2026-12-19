import { DEFAULT_MONEY_DECIMALS } from "./currency";
import { paymentToFinish } from "./debt-interest";
import { roundMoney } from "./round";
import type { ZonedCalendar } from "./zoned-calendar";

const MONTHS_PER_YEAR = 12;

export interface LoanTerms {
    annualRate: number | null;
    firstDue: Date;
    payment: number;
    paymentDay: number;
    principal: number;
    termMonths: number;
}

export interface LoanPayment {
    amount: number;
    date: Date;
    id: string;
}

export interface LoanPaymentSplit {
    interest: number;
    principal: number;
}

export interface LoanNextPayment {
    amount: number;
    due: Date;
    interest: number;
    number: number;
    principal: number;
}

export type LoanInstallmentStatus = "paid" | "next" | "upcoming";

export interface LoanInstallment {
    due: Date;
    number: number;
    paymentId: string | null;
    status: LoanInstallmentStatus;
}

export interface LoanStanding {
    installments: LoanInstallment[];
    lastDue: Date;
    next: LoanNextPayment | null;
    paidCount: number;
    paidOff: boolean;
}

export interface LoanStandingInput {
    calendar: ZonedCalendar;
    decimals?: number;
    owed: number;
    payments: readonly LoanPayment[];
    terms: LoanTerms;
    today: Date;
    trackedSince: Date;
}

export function loanDueDate(terms: LoanTerms, k: number, calendar: ZonedCalendar): Date {
    const first = calendar.parts(terms.firstDue.getTime());
    const target = new Date(Date.UTC(first.year, first.month + (k - 1), 1));
    const year = target.getUTCFullYear();
    const month = target.getUTCMonth();
    const lastDay = calendar.parts(calendar.at(year, month + 1, 0).getTime()).date;
    return calendar.at(year, month, Math.min(terms.paymentDay, lastDay));
}

function monthlyInterestOf(owed: number, annualRate: number | null, decimals: number): number {
    if (annualRate === null || annualRate <= 0) {
        return 0;
    }
    return roundMoney((owed * annualRate) / MONTHS_PER_YEAR, decimals);
}

export function splitLoanPayment(
    owed: number,
    annualRate: number | null,
    amount: number,
    decimals: number = DEFAULT_MONEY_DECIMALS
): LoanPaymentSplit {
    const balance = Math.max(0, owed);
    const payment = Math.max(0, amount);
    const interest = roundMoney(Math.min(payment, monthlyInterestOf(balance, annualRate, decimals)), decimals);
    const principal = roundMoney(Math.min(payment - interest, balance), decimals);
    return { interest, principal };
}

export function suggestedLoanPayment(
    principal: number,
    annualRate: number | null,
    termMonths: number,
    decimals: number = DEFAULT_MONEY_DECIMALS
): number {
    return paymentToFinish(principal, annualRate, termMonths, decimals);
}

export function scheduledLoanBalance(
    terms: LoanTerms,
    afterCount: number,
    decimals: number = DEFAULT_MONEY_DECIMALS
): number {
    let balance = Math.max(0, terms.principal);
    for (let paid = 0; paid < afterCount && balance > 0; paid += 1) {
        const { principal } = splitLoanPayment(balance, terms.annualRate, terms.payment, decimals);
        balance = roundMoney(Math.max(0, balance - principal), decimals);
    }
    return balance;
}

export function loanStanding({
    terms,
    owed,
    trackedSince,
    payments,
    decimals,
    calendar,
}: LoanStandingInput): LoanStanding {
    const units = decimals ?? DEFAULT_MONEY_DECIMALS;
    const term = Math.max(0, terms.termMonths);
    const dues = Array.from({ length: term }, (_, index) => loanDueDate(terms, index + 1, calendar));
    const trackedDay = calendar.dayKey(trackedSince.getTime());
    const impliedPaid = dues.filter((due) => calendar.dayKey(due.getTime()) < trackedDay).length;
    const live = payments
        .filter((payment) => calendar.dayKey(payment.date.getTime()) >= trackedDay)
        .sort((a, b) => a.date.getTime() - b.date.getTime());
    const paidCount = Math.min(term, impliedPaid + live.length);
    const balance = Math.max(0, owed);
    const paidOff = balance <= 0;
    // Uncapped: a balance left past the term still moves its due date forward with each payment.
    const firstUnpaid = impliedPaid + live.length + 1;

    const installments = dues.map((due, index): LoanInstallment => {
        const number = index + 1;
        if (number <= impliedPaid) {
            return { due, number, paymentId: null, status: "paid" };
        }
        if (number <= paidCount) {
            return { due, number, paymentId: live[number - impliedPaid - 1]?.id ?? null, status: "paid" };
        }
        return {
            due,
            number,
            paymentId: null,
            status: number === firstUnpaid && !paidOff ? "next" : "upcoming",
        };
    });

    const lastDue = dues.at(-1) ?? loanDueDate(terms, Math.max(1, term), calendar);
    let next: LoanNextPayment | null = null;
    if (!paidOff) {
        const due = dues[firstUnpaid - 1] ?? loanDueDate(terms, firstUnpaid, calendar);
        const interestDue = monthlyInterestOf(balance, terms.annualRate, units);
        const amount = roundMoney(
            firstUnpaid >= term ? balance + interestDue : Math.min(terms.payment, balance + interestDue),
            units
        );
        const { interest, principal } = splitLoanPayment(balance, terms.annualRate, amount, units);
        next = { amount, due, interest, number: firstUnpaid, principal };
    }

    return { installments, lastDue, next, paidCount, paidOff };
}
