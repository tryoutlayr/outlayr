import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { use } from "react";
import { View } from "react-native";

import { ActionMenu } from "@/components/action-menu";
import type { ActionMenuItem } from "@/components/action-menu";
import { AmountsHiddenContext } from "@/components/amount-text";
import { intervalPhrase } from "@/components/custom-schedule-sheet";
import { dueLabel } from "@/components/due-payment-row";
import { LinkRow } from "@/components/list/list-row";
import { rowFigure } from "@/components/transaction-row";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import type { TransactionWithCategory } from "@/data/transactions";
import type { UpcomingEntry } from "@/data/upcoming-merge";
import { rowAmountLabel } from "@/domain/amount-label";
import { formatSentenceDate } from "@/domain/dates";
import { entryTitle } from "@/domain/entry-title";
import { formatAmount, maskedAmount } from "@/domain/money";
import { cadenceLabel } from "@/domain/transaction-form-labels";
import { useLanguage, useTranslation } from "@/i18n/context";
import { PaymentTile } from "@/screens/settings/payment-tile";
import type { PaymentSources } from "@/screens/settings/payment-tile";

const TILE = 29;

interface PaymentRowProps {
    author: string | null;
    currency: string;
    /** Far enough ahead that a day and month alone could be any year's. */
    dated?: boolean;
    entry: UpcomingEntry;
    menuItems: (transaction: TransactionWithCategory) => readonly ActionMenuItem[];
    onPress: (entry: UpcomingEntry) => void;
    paid?: boolean;
    sources: PaymentSources;
    zone: LedgerZone;
}

/** One payment on its day. Amounts read as the month's total counts them, so the rows add up to it. */
export function PaymentRow({
    author,
    currency,
    dated = false,
    entry,
    menuItems,
    onPress,
    paid = false,
    sources,
    zone,
}: PaymentRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const money = (value: number, unit: string) =>
        hidden ? maskedAmount(unit) : formatAmount(value, unit, showCents, language);

    const day = formatSentenceDate(entry.date, language, zone);
    const facts: (string | null)[] = [
        dated ? `${day} ${zonedCalendar(zone).parts(entry.date.getTime()).year}` : day,
        paid ? t("settings.upcoming.paid") : null,
    ];
    let amount: number;
    let code: string;
    let income: boolean | null = false;
    let title: string;

    if (entry.kind === "due") {
        const { due } = entry;
        title = due.name;
        ({ amount, currency: code } = due);
        facts.push(dueLabel(due, t));
    } else {
        const { transaction } = entry;
        const transfer = transaction.transferId === transaction.id;
        const shown = rowFigure(transaction, currency, transfer);
        const kept = transaction.currency ?? currency;
        const { recurringCoefficient: every, recurringType } = transaction;
        title = entryTitle(transaction, t);
        if (recurringType > 0) {
            facts.push(
                every > 1
                    ? t("transaction.schedule.every", { interval: intervalPhrase(t, recurringType, every) })
                    : cadenceLabel(t, recurringType)
            );
        }
        amount = shown.total;
        code = shown.currency;
        if (transfer) {
            income = null;
            facts.push(t("runway.detail.transfer"));
        } else if (transaction.income) {
            income = true;
            facts.push(title === t("common.income") ? null : t("common.income"));
        }
        if (!hidden) {
            facts.push(
                shown.currency === kept ? null : money(transaction.amount, kept),
                shown.apart ? t("log.row.fee", { amount: money(shown.apart.amount, shown.apart.currency) }) : null
            );
        }
        facts.push(author);
    }

    const detail = facts.filter(Boolean).join(" · ");
    const spoken = hidden ? t("log.amounts.hidden") : rowAmountLabel({ amount, code, income, showCents }, t);
    const items = entry.kind === "transaction" ? menuItems(entry.transaction) : [];
    const overdue = entry.kind === "due" && entry.due.kind === "cuota" && entry.due.overdue;
    const row = (
        <LinkRow
            accessibilityHint={items.length > 0 ? t("log.row.actionsHint") : undefined}
            accessibilityLabel={[title, spoken, detail].filter(Boolean).join(", ")}
            detail={detail}
            leading={<PaymentTile entry={entry} size={TILE} sources={sources} />}
            onPress={() => onPress(entry)}
            title={title}
            value={`${income === true ? "+" : ""}${money(amount, code)}`}
            valueTone={overdue ? "danger" : "strong"}
        />
    );
    return items.length > 0 ? (
        <ActionMenu items={items} owner={entry.id}>
            {/* The menu lifts a picture of the row, which needs its own ground. */}
            <View className="bg-settings-card">{row}</View>
        </ActionMenu>
    ) : (
        row
    );
}
