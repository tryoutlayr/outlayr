import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import Mic01Icon from "@hugeicons-pro/core-stroke-rounded/Mic01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { MAX_STEPS } from "@outlayr/backend/confect/lib/voiceDraft";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { Button } from "panelui-native/components/button";
import { useRef } from "react";
import type { ReactNode } from "react";
import { AccessibilityInfo, Platform, Pressable, ScrollView, useWindowDimensions, View } from "react-native";
import type { ScrollViewInstance } from "react-native";
import Animated, { useReducedMotion } from "react-native-reanimated";
import type { SharedValue } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { HeroNumber } from "@/components/amount-text";
import { CategoryIconTile } from "@/components/category-icon-tile";
import { ModalClose } from "@/components/modal-close";
import { ModalTitle } from "@/components/modal-title";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useSetting } from "@/contexts/display-settings-context";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import { dictationTotals, rowDraft } from "@/domain/dictation";
import type { DictatedRow } from "@/domain/dictation";
import type { ResolvedVoiceEntry } from "@/domain/voice-entry";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useOnChange } from "@/lib/lifecycle";
import { useColors } from "@/theme/use-colors";

import { dockInset } from "./ori-dock";
import { OriLiveWords } from "./ori-listening";
import { QUICK_IN } from "./ori-stage";
import { OriWaveform } from "./ori-waveform";
import { useOriMoney } from "./use-ori-money";

interface DictateProps {
    accountName: (id: string) => string | null;
    category: (
        id: string
    ) => { name: string | null; color: string | null; icon: string | null; emoji?: string | null } | null;
    level: SharedValue<number>;
    listening: boolean;
    busy?: string;
    message?: ReactNode;
    onClose: () => void;
    onEdit: (index: number) => void;
    onFinish: () => void;
    onMore: () => void;
    onSave: () => void;
    rows: readonly DictatedRow[];
    saving?: boolean;
    retryPending?: boolean;
    words: string;
    zone: LedgerZone;
}

function DictateHeader({ rows, zone }: Pick<DictateProps, "rows" | "zone">) {
    const t = useTranslation();
    const { language } = useLanguage();
    const date = formatSentenceDate(new Date(useNow()), language, zone);
    const hidden = useSetting("hideAmounts");
    const reduced = useReducedMotion();
    const { width } = useWindowDimensions();
    const large = useAccessibilityTextSize();
    const mixed = rows.some((row) => rowDraft(row).income);
    const count = t(mixed ? "log.widget.entries" : "budgets.expenses", { count: rows.length });
    const totals = dictationTotals(rows);
    const { shown } = useOriMoney();
    useOnChange([rows.length], ([current], [previous]) => {
        if (Platform.OS === "ios" && current > previous) {
            AccessibilityInfo.announceForAccessibilityWithOptions(count, { queue: true });
        }
        return undefined;
    });
    return (
        <View
            className={cn("border-border gap-2 border-b pt-6 pb-4", !large && "flex-row items-center justify-between")}
        >
            <View className="shrink">
                <Text accessibilityLiveRegion="polite" className="text-foreground font-sans-bold text-title">
                    {count}
                </Text>
                <Text className="text-muted font-sans-medium text-callout">
                    {t("common.today")}, {date}
                </Text>
            </View>
            <View className={large ? "items-start" : "items-end"}>
                {totals.map(([code, total]) => (
                    <View className="flex-row items-center gap-1" key={code}>
                        {totals.length > 1 ? <Text className="text-muted text-footnote">{code}</Text> : null}
                        {hidden ? (
                            <Text accessibilityLabel={t("voice.answer.hidden")} className="text-foreground text-title">
                                {shown(total, code)}
                            </Text>
                        ) : (
                            <HeroNumber
                                amount={Math.abs(total)}
                                code={code}
                                fitWidth={large ? width - 110 : width * 0.36}
                                size={totals.length === 1 ? 42 : 26}
                                sign={mixed ? signed(total) : ""}
                                still={reduced}
                            />
                        )}
                    </View>
                ))}
            </View>
        </View>
    );
}

function signed(value: number) {
    if (value === 0) {
        return "";
    }
    return value > 0 ? "+" : "-";
}

function DictateRow({
    draft,
    accountName,
    category,
    onPress,
}: Pick<DictateProps, "accountName" | "category"> & { draft: ResolvedVoiceEntry; onPress: () => void }) {
    const colors = useColors();
    const t = useTranslation();
    const large = useAccessibilityTextSize();
    const { shown, spoken } = useOriMoney();
    const group = draft.pendingCategory ?? (draft.categoryId === null ? null : category(draft.categoryId));
    const account = draft.accountId === null ? null : accountName(draft.accountId);
    const missing = draft.accountUnresolved || draft.categoryUnresolved || !group?.name;
    const ask = draft.accountUnresolved ? t("voice.ask.account") : t("voice.ask.category");
    const detail = missing ? ask : [group?.name, account].filter(Boolean).join(" · ");
    const name = draft.merchant || t("transaction.sentence.blank.merchant");
    const amount = (
        <Text
            className={cn("font-sans-bold text-title tabular-nums", draft.income ? "text-income" : "text-foreground")}
        >
            {draft.income ? "+" : ""}
            {shown(draft.amount, draft.currency)}
        </Text>
    );
    return (
        <Animated.View entering={QUICK_IN}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={[
                    name,
                    t(draft.income ? "common.income" : "common.expense"),
                    detail,
                    spoken(draft.amount, draft.currency),
                ].join(", ")}
                className="border-border min-h-19 flex-row items-center gap-3 border-b py-3 active:opacity-60"
                onPress={onPress}
            >
                <CategoryIconTile
                    color={group?.color ?? colors.tint}
                    icon={group?.icon}
                    emoji={group?.emoji}
                    size={34}
                />
                <View className="flex-1">
                    <Text className="text-foreground font-sans-bold text-body">{name}</Text>
                    <Text className={cn("font-sans-medium text-footnote", missing ? "text-tint" : "text-muted")}>
                        {detail}
                    </Text>
                    {large ? amount : null}
                </View>
                {large ? null : <View className="max-w-[46%]">{amount}</View>}
                <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} />
            </Pressable>
        </Animated.View>
    );
}

export function DictateView({
    accountName,
    category,
    level,
    listening,
    busy,
    message,
    onClose,
    onEdit,
    onFinish,
    onMore,
    onSave,
    rows,
    saving,
    retryPending,
    words,
    zone,
}: DictateProps) {
    const t = useTranslation();
    const { bottom } = useSafeAreaInsets();
    const colors = useColors();
    const scroll = useRef<ScrollViewInstance>(null);
    const large = useAccessibilityTextSize();
    const mixed = rows.some((row) => rowDraft(row).income);
    const review = !listening && !busy && !retryPending;
    return (
        <View className="bg-background flex-1" style={{ paddingBottom: dockInset(bottom) }}>
            <View>
                <ModalClose accessibilityLabel={t("voice.close")} disabled={saving} edge="leading" onPress={onClose} />
                <ModalTitle>{t("voice.dictate.title")}</ModalTitle>
            </View>
            <ScrollView
                ref={scroll}
                className="flex-1"
                contentContainerClassName="grow px-6 pb-4"
                onContentSizeChange={() => {
                    if (listening) {
                        scroll.current?.scrollToEnd({ animated: false });
                    }
                }}
            >
                <DictateHeader rows={rows} zone={zone} />
                {rows.map((row, index) => (
                    <DictateRow
                        accountName={accountName}
                        category={category}
                        draft={rowDraft(row)}
                        key={index}
                        onPress={() => onEdit(index)}
                    />
                ))}
                <View className="flex-1 justify-end gap-3 pt-5">
                    {listening || busy ? (
                        <Text className="text-tint font-sans-semibold text-callout">
                            {busy ?? t("voice.state.listening")}
                        </Text>
                    ) : null}
                    {words && (listening || busy || message) ? <OriLiveWords partial={words} /> : null}
                    {message}
                </View>
            </ScrollView>
            <View className="gap-3 px-6">
                {listening ? (
                    <View className={cn("items-center gap-3", !large && "flex-row")}>
                        <View className={cn("h-10 items-center justify-center", !large && "flex-1")}>
                            <View className="h-8 w-36">
                                <OriWaveform level={level} />
                            </View>
                        </View>
                        <Pressable
                            className="bg-foreground min-h-14 flex-row items-center justify-center gap-3 rounded-full px-6 py-2 active:opacity-70"
                            accessibilityRole="button"
                            onPress={onFinish}
                        >
                            <View className="bg-background size-3 rounded-[3px]" />
                            <Text className="text-background font-sans-semibold text-body">
                                {t("voice.dictate.finish")}
                            </Text>
                        </Pressable>
                    </View>
                ) : null}
                {review ? (
                    <>
                        <Pressable
                            accessibilityRole="button"
                            className="min-h-12 flex-row items-center justify-center gap-2 active:opacity-60"
                            onPress={onMore}
                            disabled={saving || rows.length >= MAX_STEPS}
                        >
                            <HugeiconsIcon color={colors.foreground} icon={Mic01Icon} size={20} />
                            <Text className="text-foreground font-sans-semibold text-body">
                                {t("voice.dictate.more")}
                            </Text>
                        </Pressable>
                        {rows.length ? (
                            <Button
                                className="rounded-full"
                                fullWidth
                                size="lg"
                                onPress={onSave}
                                disabled={saving || rows.length > MAX_STEPS}
                            >
                                {t(mixed ? "voice.dictate.entries" : "voice.dictate.save", { count: rows.length })}
                            </Button>
                        ) : null}
                    </>
                ) : null}
            </View>
        </View>
    );
}
