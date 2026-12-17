import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useSelector } from "@tanstack/react-form";
import { useRouter } from "expo-router";
import type { ReactNode } from "react";
import { Keyboard, Pressable } from "react-native";

import { duplicateCandidatesQuery, matchingEntry } from "@/data/duplicate-entry-core";
import { NO_READ, useLiveQuery } from "@/data/live-query";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { formatSentenceDate } from "@/domain/dates";
import { formatAmount, roundToMinorUnits } from "@/domain/money";
import { numpadToNumber } from "@/domain/numpad";
import { whenIsToday } from "@/domain/transaction-form-labels";
import { useLanguage, useTranslation } from "@/i18n/context";

import type { TransactionFormValues } from "./form-values";
import { MetaLine } from "./stage/meta-line";

type DuplicateValues = Pick<TransactionFormValues, "amount" | "date" | "income" | "merchant" | "txCurrency">;

interface DuplicateFormStore {
    get: () => { values: DuplicateValues };
    subscribe: (listener: (value: { values: DuplicateValues }) => void) => { unsubscribe: () => void };
}

interface DuplicateHintOptions {
    db: Database;
    enabled: boolean;
    form: { readonly store: DuplicateFormStore };
    ledgerCurrency: string;
    mine: (total: number) => number;
    zone: LedgerZone;
}

export function useDuplicateHint({ db, enabled, form, ledgerCurrency, mine, zone }: DuplicateHintOptions): ReactNode {
    const t = useTranslation();
    const { language } = useLanguage();
    const router = useRouter();
    const nowMs = useNow();
    const income = useSelector(form.store, (s) => s.values.income);
    const dateMs = useSelector(form.store, (s) => s.values.date.getTime());
    const currency = useSelector(form.store, (s) => s.values.txCurrency) ?? ledgerCurrency;
    const rows = useLiveQuery(
        [transactions],
        () => (enabled ? duplicateCandidatesQuery(db, { date: new Date(dateMs), income, zone }) : NO_READ),
        [enabled, dateMs, income, zone]
    );
    // Selects the matched row, not the typed text: the form root re-renders when the match changes, not per keystroke.
    const match = useSelector(form.store, (s) => {
        if (!enabled) {
            return null;
        }
        const share = mine(roundToMinorUnits(numpadToNumber(s.values.amount), currency));
        return matchingEntry(rows, { amount: share, currency, merchant: s.values.merchant }, ledgerCurrency);
    });
    if (match === null) {
        return undefined;
    }
    const today = whenIsToday({ date: match.date, interval: null, now: new Date(nowMs), zone });
    const statement = t(today ? "transaction.duplicate.today" : "transaction.duplicate.onDay", {
        amount: formatAmount(match.amount, currency, true, language),
        day: formatSentenceDate(match.date, language, zone),
        merchant: match.note.trim(),
    });
    return (
        <Pressable
            accessibilityRole="button"
            onPress={() => {
                Keyboard.dismiss();
                router.push(`/transactions/${match.id}`);
            }}
        >
            <MetaLine qualifier={t("transaction.duplicate.view")} qualifierIsAction statement={statement} />
        </Pressable>
    );
}
