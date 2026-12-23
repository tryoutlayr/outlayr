import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Platform, View } from "react-native";

import type { ActionMenuItem } from "@/components/action-menu";
import { Sentence } from "@/components/sentence/sentence";
import { SentenceBlank } from "@/components/sentence/sentence-blank";
import { SentenceValue } from "@/components/sentence/sentence-value";
import { TapMenu } from "@/components/tap-menu";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import type { Account } from "@/data/accounts-core";
import { ordinalDay } from "@/data/settings-core";
import { formatSentenceDate } from "@/domain/dates";
import { LAST_DAY } from "@/domain/payday";
import type { PayPattern } from "@/domain/payday";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { PaydayRhythmParam } from "../types";
import { PaydayAmount } from "./payday-amount";
import { PaydayDateSlot } from "./payday-date-slot";
import { PaydaySlot } from "./payday-slot";

const RHYTHM_OPTIONS: readonly PaydayRhythmParam[] = ["monthly", "twice", "weekly", "fortnightly", "varies"];
const WEEKDAY_KEYS = [
    "dates.weekdayLong.0",
    "dates.weekdayLong.1",
    "dates.weekdayLong.2",
    "dates.weekdayLong.3",
    "dates.weekdayLong.4",
    "dates.weekdayLong.5",
    "dates.weekdayLong.6",
] as const;
const DAY_CHOICES = [...Array.from({ length: 30 }, (_, index) => index + 1), LAST_DAY] as const;
const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

function sentenceTemplate(mode: "pattern" | "varies", pattern: PayPattern, t: TranslateFn): string {
    if (mode === "varies") {
        return t("payday.sentence.once");
    }
    if (pattern.kind === "monthly") {
        return t("payday.sentence.day");
    }
    if (pattern.kind === "twice") {
        return t("payday.sentence.twice");
    }
    return t(pattern.weekday === 0 || pattern.weekday === 6 ? "payday.sentence.weekend" : "payday.sentence.weekday");
}

interface PaydaySentenceBlockProps {
    account: Account | null;
    amount: number;
    amountText: string;
    currency: string;
    flagged: "amount" | "date" | null;
    hasMinorUnits: boolean;
    mode: "pattern" | "varies";
    onceDate: Date | null;
    onAccount: () => void;
    onChooseDate: (next: Date) => void;
    onChooseDay: (day: number) => void;
    onChooseRhythm: (rhythm: PaydayRhythmParam) => void;
    onChooseSecond: (day: number) => void;
    onChooseWeekday: (weekday: number) => void;
    onCurrency: () => void;
    pattern: PayPattern;
    today: Date;
    zone: LedgerZone;
}

export function PaydaySentenceBlock({
    account,
    amount,
    amountText,
    currency,
    flagged,
    hasMinorUnits,
    mode,
    onceDate,
    onAccount,
    onChooseDate,
    onChooseDay,
    onChooseRhythm,
    onChooseSecond,
    onChooseWeekday,
    onCurrency,
    pattern,
    today,
    zone,
}: PaydaySentenceBlockProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const m3 = useMaterialColors();
    const android = Platform.OS === "android";
    const accent = android ? m3.primary : colors.tint;
    const textClass = android ? "text-m3-on-surface" : "text-foreground";
    const mutedClass = android ? "text-m3-on-surface-variant" : "text-muted";
    const currentRhythm: PaydayRhythmParam = mode === "varies" ? "varies" : pattern.kind;
    const onceDateLabel = onceDate === null ? null : formatSentenceDate(onceDate, language, zone);
    const dayWord = (day: number) =>
        day === LAST_DAY ? t("payday.day.last") : t("payday.day", { day: ordinalDay(day, language) });
    const weekdayWord = (weekday: number) => t(WEEKDAY_KEYS[weekday] ?? WEEKDAY_KEYS[5]);

    const rhythmItems: ActionMenuItem[] = RHYTHM_OPTIONS.map((option) => ({
        id: `rhythm-${option}`,
        label: t(`payday.option.${option}`),
        onPress: () => onChooseRhythm(option),
        state: option === currentRhythm ? "on" : "off",
    }));
    const dayItems = (current: number, exclude: number | null, pick: (day: number) => void): ActionMenuItem[] =>
        DAY_CHOICES.filter((day) => day !== exclude).map((day) => ({
            id: `day-${day}`,
            label: dayWord(day),
            onPress: () => pick(day),
            state: day === current ? "on" : "off",
        }));
    const weekdayItems = (current: number, pick: (weekday: number) => void): ActionMenuItem[] =>
        WEEKDAYS.map((weekday) => ({
            id: `weekday-${weekday}`,
            label: weekdayWord(weekday),
            onPress: () => pick(weekday),
            state: weekday === current ? "on" : "off",
        }));

    const template = sentenceTemplate(mode, pattern, t);
    const amountSplit = template.split("{amount}");
    const beforeAmount = (amountSplit[0] ?? "").trim();
    const afterAmount = (amountSplit[1] ?? "").trim();

    const accountSlot =
        account === null ? (
            <SentenceBlank
                accessibilityLabel={t("payday.field.account")}
                label={t("transfers.sentence.blank.account")}
                onPress={onAccount}
                optional
                optionalHint={t("transaction.sentence.optional")}
                testID="payday-slot-account"
            />
        ) : (
            <SentenceValue
                accessibilityLabel={t("payday.field.account")}
                onPress={onAccount}
                testID="payday-slot-account"
                value={account.name}
            />
        );
    const dateSlot = (
        <PaydayDateSlot
            accessibilityLabel={t("payday.field.date")}
            emptyLabel={t("payday.date.choose")}
            flagged={flagged === "date"}
            onChange={onChooseDate}
            range={{ start: today }}
            testID="payday-slot-date"
            value={onceDate}
            valueLabel={onceDateLabel}
            zone={zone}
        />
    );

    let sentence;
    if (mode === "varies") {
        sentence = (
            <Sentence<"date" | "account"> template={afterAmount} slots={{ account: accountSlot, date: dateSlot }} />
        );
    } else if (pattern.kind === "monthly") {
        sentence = (
            <Sentence<"rhythm" | "day" | "account">
                template={afterAmount}
                slots={{
                    account: accountSlot,
                    day: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.day")}
                            items={dayItems(pattern.day, null, onChooseDay)}
                            label={dayWord(pattern.day)}
                            testID="payday-slot-day"
                        />
                    ),
                    rhythm: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.rhythm")}
                            items={rhythmItems}
                            label={t("payday.rhythm.monthly")}
                            testID="payday-slot-rhythm"
                        />
                    ),
                }}
            />
        );
    } else if (pattern.kind === "twice") {
        const [first, second] = pattern.days;
        sentence = (
            <Sentence<"rhythm" | "day" | "second" | "account">
                template={afterAmount}
                slots={{
                    account: accountSlot,
                    day: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.day")}
                            items={dayItems(first, second, onChooseDay)}
                            label={dayWord(first)}
                            testID="payday-slot-day"
                        />
                    ),
                    rhythm: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.rhythm")}
                            items={rhythmItems}
                            label={t("payday.rhythm.twice")}
                            testID="payday-slot-rhythm"
                        />
                    ),
                    second: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.day")}
                            items={dayItems(second, first, onChooseSecond)}
                            label={dayWord(second)}
                            testID="payday-slot-second"
                        />
                    ),
                }}
            />
        );
    } else {
        sentence = (
            <Sentence<"rhythm" | "weekday" | "account">
                template={afterAmount}
                slots={{
                    account: accountSlot,
                    rhythm: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.rhythm")}
                            items={rhythmItems}
                            label={t(pattern.kind === "weekly" ? "payday.rhythm.weekly" : "payday.rhythm.fortnightly")}
                            testID="payday-slot-rhythm"
                        />
                    ),
                    weekday: (
                        <PaydaySlot
                            accessibilityLabel={t("payday.field.weekday")}
                            items={weekdayItems(pattern.weekday, onChooseWeekday)}
                            label={weekdayWord(pattern.weekday)}
                            testID="payday-slot-weekday"
                        />
                    ),
                }}
            />
        );
    }

    return (
        <View className="pt-2">
            {mode === "varies" ? (
                <>
                    <TapMenu
                        accessibilityLabel={t("payday.field.rhythm")}
                        accessibilityValue={{ text: t("payday.option.varies") }}
                        items={rhythmItems}
                        testID="payday-slot-rhythm"
                    >
                        <View
                            accessibilityLabel={t("payday.field.rhythm")}
                            accessibilityRole="button"
                            accessibilityValue={{ text: t("payday.option.varies") }}
                            className="min-h-11 flex-row items-center gap-1"
                            testID={Platform.OS === "ios" ? "payday-slot-rhythm" : undefined}
                        >
                            <Text className="font-sans-medium text-body" style={{ color: accent }}>
                                {t("payday.option.varies")}
                            </Text>
                            <HugeiconsIcon color={accent} icon={ArrowDown01Icon} size={16} strokeWidth={2} />
                        </View>
                    </TapMenu>
                    <Text
                        accessibilityRole="header"
                        className={cn("text-title pt-1", android ? "font-sans-medium" : "font-sans-bold", textClass)}
                    >
                        {t("payday.varies.title")}
                    </Text>
                    <Text className={cn("text-body pt-1 leading-snug", mutedClass)}>{t("payday.varies.detail")}</Text>
                </>
            ) : null}
            <View className={mode === "varies" ? "pt-2" : undefined}>
                {beforeAmount === "" ? null : (
                    <Text className="font-sans-medium text-grammar text-[26px] leading-[38px] tracking-tight">
                        {beforeAmount}
                    </Text>
                )}
                <PaydayAmount
                    amount={amount}
                    code={currency}
                    empty={amountText === ""}
                    flagged={flagged === "amount"}
                    onCurrency={onCurrency}
                    showCents={hasMinorUnits}
                />
                <View className="pt-1 pb-4">{sentence}</View>
            </View>
        </View>
    );
}
