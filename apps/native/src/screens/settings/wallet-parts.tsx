import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { and, eq, isNull } from "drizzle-orm";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { LinkRow } from "@/components/list/list-row";
import { RowShell } from "@/components/list/row-shell";
import { CONNECTION_ROW_LOGO } from "@/components/settings/connection-row";
import { SettingsCard } from "@/components/settings/settings-card";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useBankAccounts } from "@/data/accounts";
import { useGlobalCurrency } from "@/data/app-meta";
import { useCategoryMeta } from "@/data/categories";
import { useLiveQuery } from "@/data/live-query";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { transactions } from "@/db/schema";
import { entryTitle } from "@/domain/entry-title";
import { formatAmount, maskedAmount } from "@/domain/money";
import { resolveTransactionIdentity } from "@/domain/transaction-identity";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { usePageRouter } from "@/navigation/page-router";
import { useColors } from "@/theme/use-colors";

import { momentInWords } from "./connections";

/** A connection's logo alone in the coloured top of its page. */
export const HERO_LOGO = 58;

const MINUS = "\u2212";

const startSentence = (words: string, language: Language) =>
    words.charAt(0).toLocaleUpperCase(language) + words.slice(1);

/** The last entry that logged itself, which opens it. */
export function LastEntry({ db, txId }: { db: Database; txId: string }) {
    const t = useTranslation();
    const router = usePageRouter();
    const { language } = useLanguage();
    const { showCents, use24Hour } = useDisplaySettings().state;
    const hidden = useSetting("hideAmounts");
    const ledgerCurrency = useGlobalCurrency(db);
    const accounts = useBankAccounts(db);
    const categories = useCategoryMeta(db);
    const now = useNow();
    const rows = useLiveQuery(
        transactions,
        () =>
            db
                .select({
                    accountId: transactions.accountId,
                    amount: transactions.amount,
                    categoryId: transactions.categoryId,
                    currency: transactions.currency,
                    customColor: transactions.customColor,
                    date: transactions.date,
                    emoji: transactions.emoji,
                    icon: transactions.icon,
                    imageColor: transactions.imageColor,
                    imageUri: transactions.imageUri,
                    income: transactions.income,
                    note: transactions.note,
                })
                .from(transactions)
                .where(and(eq(transactions.id, txId), isNull(transactions.deletedAt)))
                .limit(1),
        [txId]
    );
    const [row] = rows;
    if (!row) {
        // Deleted, or erased: the next purchase writes a fresh pointer.
        return null;
    }
    const category = row.categoryId === null ? undefined : categories.get(row.categoryId);
    const identity = resolveTransactionIdentity({
        ...row,
        categoryColor: category?.color ?? null,
        categoryEmoji: category?.emoji ?? null,
        categoryIcon: category?.icon ?? null,
    });
    const account = accounts.find((candidate) => candidate.id === row.accountId);
    const when = momentInWords(row.date.getTime(), { language, now, t, use24Hour });
    const title = entryTitle({ ...row, categoryName: category?.name }, t);
    const detail = `${startSentence(when, language)} · ${account?.name ?? t("settings.wallet.unattached")}`;
    const code = row.currency ?? ledgerCurrency;
    const amount = hidden ? maskedAmount(code) : formatAmount(row.amount, code, showCents, language);

    return (
        <SettingsCard title={t("settings.wallet.lastSection")}>
            <LinkRow
                accessibilityLabel={hidden ? `${title}, ${detail}, ${t("log.amounts.hidden")}` : undefined}
                detail={detail}
                leading={
                    <CategoryIconTile
                        color={identity.color}
                        emoji={identity.emoji}
                        icon={identity.icon}
                        imageUri={row.imageUri}
                        size={CONNECTION_ROW_LOGO}
                        type="solid"
                    />
                }
                onPress={() => router.push(`/transactions/${txId}`)}
                title={title}
                value={`${row.income ? "+" : MINUS}${amount}`}
                valueTone="strong"
            />
        </SettingsCard>
    );
}

/** The shortcut is on: a purchase or a notification has come through it. */
export function ShortcutOn({ name }: { name?: string }) {
    const t = useTranslation();
    const colors = useColors();
    return (
        <RowShell detail={name} title={t("common.on")}>
            <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={20} strokeWidth={2.4} />
        </RowShell>
    );
}
