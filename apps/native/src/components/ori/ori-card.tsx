import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Image } from "expo-image";
import { Pressable, useWindowDimensions, View } from "react-native";
import Animated from "react-native-reanimated";

import { HeroNumber } from "@/components/amount-text";
import { intervalPhrase } from "@/components/custom-schedule-sheet";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useNow } from "@/data/use-now";
import { formatRelativeDay, formatSentenceDate } from "@/domain/dates";
import { formatAmount } from "@/domain/money";
import type { ResolvedRecurrence, ResolvedVoiceEntry, ResolvedVoiceTransfer } from "@/domain/voice-entry";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

import { AFTER_ARRIVAL, OriTarget, QUICK_OUT } from "./ori-stage";
import type { OriField } from "./ori-stage";

const LOGO_SIZE = 30;
const LOGO_RADIUS = 8;
const CHEVRON_SIZE = 16;
const AMOUNT_SIZE = 58;

function Hairline() {
    return <View className="bg-border h-px" />;
}

function Chevron() {
    const colors = useColors();
    return <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={CHEVRON_SIZE} strokeWidth={2.2} />;
}

interface OriRowProps {
    /** The quote whose words land on this value. */
    field?: OriField;
    label: string;
    onPress: () => void;
    question?: boolean;
    suggested?: boolean;
    value: string;
}

export function OriFieldRow({ field, label, onPress, question = false, suggested = false, value }: OriRowProps) {
    const t = useTranslation();
    // Side by side at the largest sizes, a value breaks in the middle of a word.
    const stacked = useAccessibilityTextSize();
    const valueClass = cn(
        question ? "text-tint" : "text-foreground",
        "font-sans-semibold text-body shrink",
        !stacked && "text-right"
    );
    return (
        <Pressable
            accessibilityLabel={[label, value, suggested ? t("voice.suggested") : null].filter(Boolean).join(", ")}
            accessibilityRole="button"
            className={cn(
                "min-h-[56px] justify-between py-3 active:opacity-60",
                stacked ? "gap-1" : "flex-row items-center gap-3"
            )}
            onPress={onPress}
        >
            <View className="shrink">
                <Text className="text-foreground font-sans-medium text-body">{label}</Text>
                {suggested ? (
                    <Animated.View entering={AFTER_ARRIVAL} exiting={QUICK_OUT}>
                        <Text className="text-muted font-sans-medium text-footnote">{t("voice.suggested")}</Text>
                    </Animated.View>
                ) : null}
            </View>
            <View className={cn("flex-row items-center gap-1.5", stacked ? "justify-between" : "flex-1 justify-end")}>
                {field === undefined ? (
                    <Text className={valueClass}>{value}</Text>
                ) : (
                    <OriTarget field={field}>
                        <Text className={valueClass}>{value}</Text>
                    </OriTarget>
                )}
                <Chevron />
            </View>
        </Pressable>
    );
}

export function OriMerchantRow({ mark, name, onPress }: { mark: string | null; name: string; onPress: () => void }) {
    const t = useTranslation();
    return (
        <Pressable
            accessibilityLabel={`${t("transaction.field.merchant")}, ${name.trim() === "" ? t("transaction.sentence.blank.merchant") : name}`}
            accessibilityRole="button"
            className="min-h-[52px] flex-row items-center gap-3 py-2 active:opacity-60"
            onPress={onPress}
        >
            {mark === null ? null : (
                <Image
                    accessible={false}
                    accessibilityIgnoresInvertColors
                    contentFit="cover"
                    source={{ uri: mark }}
                    style={{ borderRadius: LOGO_RADIUS, height: LOGO_SIZE, width: LOGO_SIZE }}
                />
            )}
            <View className="flex-1 flex-row">
                <OriTarget field="merchant">
                    <Text className="text-foreground font-sans-semibold text-title">
                        {name.trim() === "" ? t("transaction.sentence.blank.merchant") : name}
                    </Text>
                </OriTarget>
            </View>
            <Chevron />
        </Pressable>
    );
}

interface OriAmountRowProps {
    amount: number;
    code: string;
    /** Null on a transfer, whose accounts already say which way the money went. */
    income: boolean | null;
    onPress: () => void;
}

export function OriAmountValue({
    amount,
    code,
    fitWidth,
    income,
}: {
    amount: number;
    code: string;
    fitWidth?: number;
    income: boolean;
}) {
    return (
        <HeroNumber
            amount={amount}
            code={code}
            fitWidth={fitWidth}
            showCents
            sign={income ? "+" : ""}
            size={AMOUNT_SIZE}
            toneClass={income ? "text-income" : "text-foreground"}
        />
    );
}

export function OriAmountRow({ amount, code, income, onPress }: OriAmountRowProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const { width } = useWindowDimensions();
    const fitWidth = Math.max(120, Math.min(width - 112, 420));
    const kind = income === null ? null : t(income ? "common.income" : "common.expense");
    return (
        <Pressable
            accessibilityLabel={[t("transaction.field.amount"), kind, formatAmount(amount, code, true, language)]
                .filter(Boolean)
                .join(", ")}
            accessibilityRole="button"
            className="min-h-[84px] flex-row items-center justify-between gap-2 py-2 active:opacity-70"
            onPress={onPress}
        >
            <View className="flex-1" pointerEvents="none">
                <OriTarget field="amount">
                    <OriAmountValue amount={amount} code={code} fitWidth={fitWidth} income={income === true} />
                </OriTarget>
            </View>
            <Chevron />
        </Pressable>
    );
}

export function scheduleLabel(t: ReturnType<typeof useTranslation>, recurrence: ResolvedRecurrence) {
    return t("transaction.schedule.every", { interval: intervalPhrase(t, recurrence.type, recurrence.coefficient) });
}

function dateLabel(
    date: Date,
    now: Date,
    language: ReturnType<typeof useLanguage>["language"],
    t: ReturnType<typeof useTranslation>,
    zone: LedgerZone
) {
    const calendar = zonedCalendar(zone);
    const day = calendar.startOfDay(date).getTime();
    const today = calendar.startOfDay(now).getTime();
    const yesterday = calendar.startOfDay(calendar.addDays(now, -1)).getTime();
    const short = formatSentenceDate(date, language, zone);
    if (day === today) {
        return `${t("common.today")}, ${short}`;
    }
    if (day === yesterday) {
        return `${t("common.yesterday")}, ${short}`;
    }
    return formatRelativeDay(date, now, language, zone);
}

export function OriDateRow({
    date,
    now,
    onPress,
    suggested,
    zone,
}: {
    date: Date;
    now: Date;
    onPress: () => void;
    suggested: boolean;
    zone: LedgerZone;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const shown = dateLabel(date, now, language, t, zone);
    return (
        <OriFieldRow
            field="date"
            label={t("transaction.field.date")}
            onPress={onPress}
            suggested={suggested}
            value={shown}
        />
    );
}

export function OriScheduleRow({ onPress, recurrence }: { onPress: () => void; recurrence: ResolvedRecurrence }) {
    const t = useTranslation();
    return (
        <OriFieldRow
            field="schedule"
            label={t("transaction.field.schedule")}
            onPress={onPress}
            value={scheduleLabel(t, recurrence)}
        />
    );
}

export function OriDetailsRow({ details, label, onPress }: { details: string; label: string; onPress: () => void }) {
    return <OriFieldRow label={label} onPress={onPress} value={details} />;
}

export function OriTransferFromRow({
    name,
    onPress,
    suggested,
}: {
    name: string;
    onPress: () => void;
    suggested: boolean;
}) {
    const t = useTranslation();
    return <OriFieldRow label={t("voice.transfer.from")} onPress={onPress} suggested={suggested} value={name} />;
}

export function OriTransferToRow({
    name,
    onPress,
    suggested,
}: {
    name: string;
    onPress: () => void;
    suggested: boolean;
}) {
    const t = useTranslation();
    return <OriFieldRow label={t("voice.transfer.to")} onPress={onPress} suggested={suggested} value={name} />;
}

export interface OriEntryCardProps {
    accountName: (id: string) => string | null;
    /** False when an entry without an account is fine as it is. */
    asksAccount: boolean;
    categoryName: (id: string) => string | null;
    draft: ResolvedVoiceEntry;
    mark: string | null;
    onAccount: () => void;
    onAmount: () => void;
    onCategory: () => void;
    onDate: () => void;
    onDetails: () => void;
    onMerchant: () => void;
    onSchedule: () => void;
    showCategorySuggested: boolean;
    showDateSuggested: boolean;
    zone: LedgerZone;
}

export type OriEntryFieldsProps = Omit<OriEntryCardProps, "mark" | "onAmount" | "onMerchant">;

/** Everything about an expense or income but its name and amount. */
export function OriEntryFields({
    accountName,
    asksAccount,
    categoryName,
    draft,
    onAccount,
    onCategory,
    onDate,
    onDetails,
    onSchedule,
    showCategorySuggested,
    showDateSuggested,
    zone,
}: OriEntryFieldsProps) {
    const t = useTranslation();
    const now = new Date(useNow());
    const category = draft.pendingCategory?.name ?? (draft.categoryId === null ? null : categoryName(draft.categoryId));
    const account = draft.accountId === null ? null : accountName(draft.accountId);
    const accountMissing = draft.accountUnresolved || (account === null && asksAccount);
    const shownDate = draft.date;
    const schedule = draft.recurrence;

    return (
        <View>
            <Hairline />
            <OriFieldRow
                field="category"
                label={t("transaction.field.category")}
                onPress={onCategory}
                question={category === null || draft.categoryUnresolved}
                suggested={showCategorySuggested && category !== null && !draft.categoryUnresolved}
                value={category === null || draft.categoryUnresolved ? t("voice.ask.category") : category}
            />
            <Hairline />
            <OriFieldRow
                field="account"
                label={t("transaction.field.account")}
                onPress={onAccount}
                question={accountMissing}
                value={accountMissing ? t("voice.ask.account") : (account ?? t("transaction.account.none"))}
            />
            <Hairline />
            <OriDateRow
                date={shownDate}
                key="date"
                now={now}
                onPress={onDate}
                suggested={showDateSuggested}
                zone={zone}
            />
            {schedule === null ? null : (
                <>
                    <Hairline />
                    <OriScheduleRow key="schedule" onPress={onSchedule} recurrence={schedule} />
                </>
            )}
            {draft.details === null || draft.details.trim() === "" ? null : (
                <>
                    <Hairline />
                    <OriDetailsRow
                        details={draft.details}
                        key="details"
                        label={t("transaction.field.notes")}
                        onPress={onDetails}
                    />
                </>
            )}
            <Hairline />
        </View>
    );
}

export function OriEntryCard({ mark, onAmount, onMerchant, ...fields }: OriEntryCardProps) {
    const { draft } = fields;
    return (
        <View>
            <OriMerchantRow mark={mark} name={draft.merchant} onPress={onMerchant} />
            <OriAmountRow amount={draft.amount} code={draft.currency} income={draft.income} onPress={onAmount} />
            <OriEntryFields {...fields} />
        </View>
    );
}

export interface OriTransferCardProps {
    accountName: (id: string) => string | null;
    fromName: string | null;
    onAmount: () => void;
    onDate: () => void;
    onDetails: () => void;
    onFrom: () => void;
    onTo: () => void;
    showFromSuggested: boolean;
    showToSuggested: boolean;
    showDateSuggested: boolean;
    toName: string | null;
    draft: ResolvedVoiceTransfer;
    zone: LedgerZone;
}

export type OriTransferFieldsProps = Omit<OriTransferCardProps, "onAmount">;

/** Everything about a transfer but its amount. */
export function OriTransferFields({
    accountName,
    draft,
    fromName,
    onDate,
    onDetails,
    onFrom,
    onTo,
    showDateSuggested,
    showFromSuggested,
    showToSuggested,
    toName,
    zone,
}: OriTransferFieldsProps) {
    const t = useTranslation();
    const now = new Date(useNow());
    const from = draft.fromAccount === null ? fromName : accountName(draft.fromAccount.id);
    const to = draft.toAccount === null ? toName : accountName(draft.toAccount.id);
    const shownDate = draft.date;

    return (
        <View>
            <Hairline />
            <OriTransferFromRow
                key="from"
                name={from ?? t("log.review.unfiled")}
                onPress={onFrom}
                suggested={showFromSuggested && from !== null}
            />
            <Hairline />
            <OriTransferToRow
                key="to"
                name={to ?? t("log.review.unfiled")}
                onPress={onTo}
                suggested={showToSuggested && to !== null}
            />
            <Hairline />
            <OriDateRow
                date={shownDate}
                key="date"
                now={now}
                onPress={onDate}
                suggested={showDateSuggested}
                zone={zone}
            />
            {draft.details === null || draft.details.trim() === "" ? null : (
                <>
                    <Hairline />
                    <OriDetailsRow
                        details={draft.details}
                        key="details"
                        label={t("transfers.field.note")}
                        onPress={onDetails}
                    />
                </>
            )}
        </View>
    );
}

export function OriTransferCard({ onAmount, ...fields }: OriTransferCardProps) {
    const { amount, currency } = fields.draft;
    return (
        <View>
            <OriAmountRow amount={amount} code={currency} income={null} onPress={onAmount} />
            <OriTransferFields {...fields} />
        </View>
    );
}
