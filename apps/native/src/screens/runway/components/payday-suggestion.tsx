import * as Cause from "effect/Cause";
import { useRef, useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";
import Svg, { Line } from "react-native-svg";

import { InlineFailure } from "@/components/form/inline-failure";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import type { RunwayAccount } from "@/data/runway";
import { formatSentenceDate } from "@/domain/dates";
import { formatAmount, maskedAmount } from "@/domain/money";
import { paydaysFrom } from "@/domain/payday";
import type { PayPattern } from "@/domain/payday";
import type { DetectedPayday } from "@/domain/payday-detect";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { useHaptics } from "@/lib/use-haptics";
import { SheetCommitButton } from "@/screens/budgets/components/sheet-commit-button";
import { dayWord, weekdayWord } from "@/screens/payday/words";
import { SILENT } from "@/state/atom-command";
import { dismissPaydayCommand, savePaydayCommand } from "@/state/payday-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

function questionFor(pattern: PayPattern, language: Language, t: TranslateFn): string {
    switch (pattern.kind) {
        case "monthly": {
            return t("payday.detected.repeat.monthly", { day: dayWord(pattern.day, language, t) });
        }
        case "twice": {
            return t("payday.detected.repeat.twice", {
                day: dayWord(pattern.days[0], language, t),
                second: dayWord(pattern.days[1], language, t),
            });
        }
        case "weekly": {
            return t("payday.detected.repeat.weekly", { weekday: weekdayWord(pattern.weekday, t) });
        }
        case "fortnightly": {
            return t("payday.detected.repeat.fortnightly", { weekday: weekdayWord(pattern.weekday, t) });
        }
        default: {
            const unhandled: never = pattern;
            return unhandled;
        }
    }
}

interface PaydaySuggestionProps {
    accounts: readonly RunwayAccount[];
    currency: string;
    onEdit: () => void;
    suggestion: DetectedPayday;
}

export function PaydaySuggestion({ accounts, currency, onEdit, suggestion }: PaydaySuggestionProps) {
    const db = useDatabase();
    const t = useTranslation();
    const { language } = useLanguage();
    const zone = useLedgerZone(db);
    const { showCents } = useDisplaySettings().state;
    const hidden = useSetting("hideAmounts");
    const colors = useColors();
    const m3 = useMaterialColors();
    const android = Platform.OS === "android";
    const largeText = useAccessibilityTextSize();
    const haptics = useHaptics();
    const [saving, setSaving] = useState(false);
    const [failure, setFailure] = useState<string | null>(null);
    const busy = useRef(false);
    const accent = android ? m3.primary : colors.tint;
    const hairline = android ? m3.outlineVariant : colors.separator;
    const textColor = android ? "text-m3-on-surface" : "text-foreground";
    const mutedColor = android ? "text-m3-on-surface-variant" : "text-muted";
    const ink = android ? m3.onSurface : colors.foreground;
    const pageBackground = android ? m3.surface : colors.background;
    const minHeight = android ? 48 : 44;
    const entryCurrency = suggestion.latest.currency ?? currency;
    const money = (amount: number) =>
        hidden ? maskedAmount(entryCurrency) : formatAmount(amount, entryCurrency, showCents, language);
    const amountLabel = money(suggestion.latest.amount);
    const account =
        suggestion.latest.accountId === null || !suggestion.sameAccount
            ? null
            : (accounts.find((row) => row.id === suggestion.latest.accountId) ?? null);
    let copyKey:
        | "payday.detected.deposits"
        | "payday.detected.deposits.noAccount"
        | "payday.detected.last"
        | "payday.detected.last.noAccount";
    if (suggestion.steady) {
        copyKey = account === null ? "payday.detected.deposits.noAccount" : "payday.detected.deposits";
    } else {
        copyKey = account === null ? "payday.detected.last.noAccount" : "payday.detected.last";
    }
    const deposits =
        account === null
            ? t(copyKey, { amount: amountLabel, count: suggestion.count })
            : t(copyKey, { account: account.name, amount: amountLabel, count: suggestion.count });
    const loggedDates = suggestion.logged.map((date) => formatSentenceDate(date, language, zone));
    const suggestedDates = paydaysFrom(suggestion.pattern, suggestion.next, 2, zone).map((date) =>
        formatSentenceDate(date, language, zone)
    );
    const question = questionFor(suggestion.pattern, language, t);
    const scheduleLabel = t("payday.detected.schedule", { amount: amountLabel });
    const halves = [
        { caption: t("payday.detected.logged"), dates: loggedDates, suggested: false },
        { caption: t("payday.detected.suggested"), dates: suggestedDates, suggested: true },
    ] as const;

    const fail = (cause: Cause.Cause<unknown>) => {
        console.error("Failed to save the payday", Cause.squash(cause));
        haptics("error");
        busy.current = false;
        setSaving(false);
        setFailure(t("payday.error.saveFailed"));
    };
    const save = useAtomAction(
        savePaydayCommand,
        {
            onFailure: fail,
            onSuccess: () => {
                haptics("success");
            },
        },
        SILENT
    );
    const dismiss = useAtomAction(
        dismissPaydayCommand,
        {
            onFailure: fail,
            onSuccess: () => {
                haptics("success");
            },
        },
        SILENT
    );

    const schedule = () => {
        if (busy.current) {
            return;
        }
        setFailure(null);
        busy.current = true;
        setSaving(true);
        save({
            accountId: suggestion.latest.accountId,
            amount: suggestion.latest.amount,
            categoryId: suggestion.latest.categoryId,
            currency: entryCurrency,
            db,
            name: suggestion.latest.note.trim() || t("payday.title"),
            next: suggestion.next,
            pattern: suggestion.pattern,
            source: "suggestion",
        });
    };
    const dismissSuggestion = () => {
        if (busy.current) {
            return;
        }
        setFailure(null);
        busy.current = true;
        setSaving(true);
        dismiss({ db, keys: suggestion.dismisses });
    };
    const disabledStyle = saving ? { minHeight, opacity: 0.4 } : { minHeight };

    const graphic = (
        <View className="flex-row gap-3 pt-4">
            {halves.map(({ caption, dates, suggested }) => (
                <View
                    accessible
                    accessibilityLabel={`${caption}, ${dates.join(", ")}`}
                    className="flex-1"
                    key={suggested ? "suggested" : "logged"}
                >
                    <Text className={cn("text-caption text-center", mutedColor)}>{caption}</Text>
                    <View style={styles.track}>
                        {suggested ? (
                            // iOS draws a dashed border on one side as a solid line.
                            <Svg height={1} width="100%">
                                <Line
                                    stroke={accent}
                                    strokeDasharray="4 3"
                                    strokeWidth={1}
                                    x1="0"
                                    x2="100%"
                                    y1="0.5"
                                    y2="0.5"
                                />
                            </Svg>
                        ) : (
                            <View style={{ backgroundColor: ink, height: 1 }} />
                        )}
                        {[0, 1].map((index) => (
                            <View
                                key={index}
                                style={[
                                    styles.dot,
                                    index === 0 ? styles.dotFirst : styles.dotSecond,
                                    suggested
                                        ? { backgroundColor: pageBackground, borderColor: accent, borderWidth: 1 }
                                        : { backgroundColor: ink },
                                ]}
                            />
                        ))}
                    </View>
                    <View className="flex-row">
                        {dates.map((date) => (
                            <Text
                                className={cn(
                                    "font-sans-medium text-body flex-1 text-center",
                                    suggested ? "" : textColor
                                )}
                                key={date}
                                style={suggested ? { color: accent } : undefined}
                            >
                                {date}
                            </Text>
                        ))}
                    </View>
                </View>
            ))}
        </View>
    );

    const plain = (
        <View className="gap-1 pt-4">
            {halves.map(({ caption, dates, suggested }) => (
                <View
                    accessible
                    accessibilityLabel={`${caption}, ${dates.join(", ")}`}
                    className="flex-row flex-wrap items-baseline gap-x-3 gap-y-0.5 py-1"
                    key={suggested ? "suggested" : "logged"}
                >
                    <Text className={cn("text-caption", mutedColor)}>{caption}</Text>
                    {dates.map((date) => (
                        <Text
                            className={cn("font-sans-medium text-body", suggested ? "" : textColor)}
                            key={date}
                            style={suggested ? { color: accent } : undefined}
                        >
                            {date}
                        </Text>
                    ))}
                </View>
            ))}
        </View>
    );

    return (
        <View>
            <Text
                accessibilityRole="header"
                className={cn("text-title android:font-sans-medium ios:font-sans-bold", textColor)}
                style={styles.heading}
            >
                {t("payday.detected.title")}
            </Text>
            <Text className={cn("text-callout leading-snug", mutedColor)}>{deposits}</Text>
            {largeText ? plain : graphic}
            <Text className={cn("text-body pt-4 leading-snug", textColor)}>{question}</Text>
            <View className="pt-4">
                <InlineFailure message={failure} />
                <SheetCommitButton
                    disabled={saving}
                    label={scheduleLabel}
                    onPress={schedule}
                    testID="payday-suggestion-save"
                />
            </View>
            <View className="flex-row flex-wrap items-center justify-between gap-x-4 gap-y-1">
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saving }}
                    className="justify-center active:opacity-60"
                    disabled={saving}
                    onPress={dismissSuggestion}
                    style={disabledStyle}
                    testID="payday-suggestion-dismiss"
                >
                    <Text className={cn("font-sans-medium text-body", mutedColor)}>{t("payday.detected.dismiss")}</Text>
                </Pressable>
                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saving }}
                    className="justify-center active:opacity-60"
                    disabled={saving}
                    onPress={onEdit}
                    style={disabledStyle}
                    testID="payday-suggestion-edit"
                >
                    <Text className="font-sans-medium text-body" style={{ color: accent }}>
                        {t("payday.detected.edit")}
                    </Text>
                </Pressable>
            </View>
            <View style={{ backgroundColor: hairline, height: StyleSheet.hairlineWidth }} />
        </View>
    );
}

const styles = StyleSheet.create({
    dot: { borderRadius: 4, height: 7, marginLeft: -3.5, position: "absolute", top: 2.5, width: 7 },
    dotFirst: { left: "25%" },
    dotSecond: { left: "75%" },
    heading: { marginBottom: 6 },
    track: { height: 12, justifyContent: "center", marginBottom: 4, marginTop: 6 },
});
