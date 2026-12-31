import * as Cause from "effect/Cause";
import { useState } from "react";
import { Pressable, View } from "react-native";
import Animated, { FadeOut, LinearTransition } from "react-native-reanimated";

import { RowAmount } from "@/components/amount-text";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { CompactRowsContext } from "@/components/compact-rows";
import { RowShell } from "@/components/list/row-shell";
import { AreaPicture } from "@/components/settings/area-header";
import { AreaPage } from "@/components/settings/area-page";
import { FailureCard } from "@/components/settings/failure-card";
import { ICON_TILE_SIZE } from "@/components/settings/icon-tile";
import { SettingsCard } from "@/components/settings/settings-card";
import { Text } from "@/components/text";
import { feeGlyph } from "@/components/transaction-row";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useLiveQuery } from "@/data/live-query";
import { deletedTransactionsQuery } from "@/data/transactions-core";
import type { DeletedTransaction } from "@/data/transactions-core";
import { categories, transactions } from "@/db/schema";
import { dueDay, formatSentenceDate, formatTargetDate } from "@/domain/dates";
import { entryTitle } from "@/domain/entry-title";
import { formatFixed } from "@/domain/money";
import { FALLBACK_IDENTITY_COLOR, resolveTransactionIdentity } from "@/domain/transaction-identity";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { usePageFailure } from "@/hooks/use-page-failure";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { SILENT } from "@/state/atom-command";
import { restoreTransactionCommand } from "@/state/ledger-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { EASE_OUT } from "@/theme/motion";

const LEAVE = FadeOut.duration(160);
const CLOSE_UP = LinearTransition.duration(280).easing(EASE_OUT);

export function RecentlyDeleted() {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const currency = useGlobalCurrency(db);
    const rows = useLiveQuery([transactions, categories], () => deletedTransactionsQuery(db));
    const { clear, fail, failure } = usePageFailure();

    return (
        <AreaPage
            area="data"
            header={
                <AreaPicture
                    caption={t("settings.home.transactions", {
                        count: rows.length,
                        shown: formatFixed(rows.length, 0, language),
                    })}
                    title={t("settings.deleted.section")}
                />
            }
            title={t("settings.deleted.navTitle")}
        >
            <FailureCard failure={failure} />
            {rows.length === 0 ? (
                <Text className="text-subtitle text-foreground px-1 pt-1">{t("settings.deleted.empty")}</Text>
            ) : (
                <SettingsCard footer={t("settings.deleted.footer")}>
                    {rows.map((row) => (
                        <Animated.View exiting={LEAVE} key={row.id} layout={CLOSE_UP}>
                            <DeletedRow
                                currency={currency}
                                onFailure={() =>
                                    fail({
                                        body: t("settings.deleted.failedBody"),
                                        title: t("settings.deleted.failedTitle"),
                                    })
                                }
                                onStart={clear}
                                row={row}
                            />
                        </Animated.View>
                    ))}
                </SettingsCard>
            )}
        </AreaPage>
    );
}

function deletedWhen(date: Date, language: Language, t: TranslateFn): string {
    const now = new Date();
    const { days } = dueDay(date, now, language);
    if (days === 0) {
        return t("settings.deleted.deletedToday");
    }
    if (days === -1) {
        return t("settings.deleted.deletedYesterday");
    }
    const thisYear = date.getFullYear() === now.getFullYear();
    return t("settings.deleted.deletedOn", {
        date: thisYear ? formatSentenceDate(date, language) : formatTargetDate(date, language),
    });
}

interface DeletedRowProps {
    currency: string;
    onFailure: () => void;
    onStart: () => void;
    row: DeletedTransaction;
}

function DeletedRow({ currency, onFailure, onStart, row }: DeletedRowProps) {
    const db = useDatabase();
    const { showCents } = useDisplaySettings().state;
    const t = useTranslation();
    const { language } = useLanguage();
    const largeText = useAccessibilityTextSize();
    const [restoring, setRestoring] = useState(false);
    const restoreTransaction = useAtomAction(
        restoreTransactionCommand,
        {
            onFailure: (cause) => {
                console.error("Restore failed", Cause.squash(cause));
                onFailure();
            },
            // Also on success: a fee whose purchase has a new one is refused without an error, and its row stays.
            onSettled: () => setRestoring(false),
        },
        SILENT
    );
    // Tombstones only: the fallback just satisfies nullability.
    const when = row.deletedAt ?? row.date;
    const title = entryTitle(row, t);
    const amount = (
        <CompactRowsContext value>
            <RowAmount
                amount={row.amount}
                code={row.currency ?? currency}
                income={row.income}
                isFuture={false}
                showCents={showCents}
            />
        </CompactRowsContext>
    );

    return (
        <View style={restoring ? { opacity: 0.5 } : undefined}>
            <RowShell
                below={largeText ? amount : undefined}
                detail={deletedWhen(when, language, t)}
                leading={<EntryIcon row={row} />}
                title={title}
            >
                {/* A long "Restore" goes under the amount instead of past the card. */}
                <View className="shrink flex-row flex-wrap items-center justify-end gap-x-2.5">
                    {largeText ? null : amount}
                    <Pressable
                        // Every button says "Restore", so the entry is named for screen readers.
                        accessibilityLabel={t("settings.deleted.restoreEntry", {
                            note: title,
                        })}
                        accessibilityRole="button"
                        accessibilityState={{ busy: restoring }}
                        className="min-h-11 shrink justify-center active:opacity-60"
                        disabled={restoring}
                        onPress={() => {
                            onStart();
                            setRestoring(true);
                            restoreTransaction({ db, id: row.id });
                        }}
                    >
                        <Text adjustsFontSizeToFit className="font-sans-bold text-subtitle text-tint" numberOfLines={1}>
                            {t("settings.deleted.restore")}
                        </Text>
                    </Pressable>
                </View>
            </RowShell>
        </View>
    );
}

/** The icon the Log gives the entry. */
function EntryIcon({ row }: { row: DeletedRowProps["row"] }) {
    const isFee = row.feeForId !== null;
    const identity = isFee
        ? { color: FALLBACK_IDENTITY_COLOR, emoji: null, icon: null }
        : resolveTransactionIdentity(row);
    return (
        <CategoryIconTile
            color={identity.color}
            emoji={identity.emoji}
            glyph={isFee ? feeGlyph : undefined}
            icon={identity.icon}
            imageUri={row.imageUri}
            size={ICON_TILE_SIZE}
            type="solid"
        />
    );
}
