import CheckmarkCircle02Icon from "@hugeicons-pro/core-solid-rounded/CheckmarkCircle02Icon";
import CircleIcon from "@hugeicons-pro/core-stroke-rounded/CircleIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { roundMoney } from "@outlayr/money/round";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { formatRelativeDay } from "@/domain/dates";
import { minorUnitsFor } from "@/domain/money";
import { chosenWrites, isChosen } from "@/domain/ori-plan";
import type { PlanProblem, PlanRow, ReadPlan } from "@/domain/ori-plan";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { DISSOLVE_MS } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { amountsOf, detailOf, problemText, rowName } from "./plan-wording";
import { useOriMoney } from "./use-ori-money";

const CHECK_SIZE = 24;
/** Each row lands a beat after the one above, up to the ones a screen holds. */
const STAGGER_MS = 35;
const STAGGERED_ROWS = 8;

const rowIn = (index: number) =>
    FadeIn.delay(Math.min(index, STAGGERED_ROWS) * STAGGER_MS)
        .duration(DISSOLVE_MS)
        .reduceMotion(ReduceMotion.Never);

const onlyDeletes = (rows: readonly PlanRow[]) =>
    rows.every(({ write }) => write === null || write.do === "delete") && rows.some(({ write }) => write !== null);

/** Budgets and goals are not entries, so taking only those away is counted as changes. */
const onlyRemoves = (rows: readonly PlanRow[]) =>
    rows.every(({ write }) => write === null || write.do === "removeBudget" || write.do === "removeGoal") &&
    rows.some(({ write }) => write !== null);

/** What the person can still say or pick to make the row whole. */
const LACKS: ReadonlySet<PlanProblem["kind"]> = new Set(["incomplete", "needsAccount", "needsCategory", "needsDate"]);

export const planCount = (plan: ReadPlan) => chosenWrites(plan).length;

export function planTitle(plan: ReadPlan, t: TranslateFn): string {
    const count = planCount(plan);
    if (count === 0) {
        const asks = plan.rows.some(({ choice }) => choice !== null);
        const lacks = plan.rows.some(({ problem }) => problem !== null && LACKS.has(problem.kind));
        const empty = lacks ? "voice.plan.lacks" : "voice.plan.none";
        return t(asks ? "voice.plan.which" : empty);
    }
    return t(onlyDeletes(plan.rows) ? "voice.plan.toDelete" : "voice.plan.toSave", { count });
}

export function planAction(plan: ReadPlan, t: TranslateFn): string {
    const count = planCount(plan);
    const deletes = onlyDeletes(plan.rows);
    if (onlyRemoves(plan.rows)) {
        return t("common.delete");
    }
    if (count === 0) {
        return t(deletes ? "common.delete" : "voice.action.save");
    }
    return t(deletes ? "voice.plan.delete" : "voice.plan.save", { count });
}

function Check({ checked }: { checked: boolean }) {
    const colors = useColors();
    return (
        <HugeiconsIcon
            color={checked ? colors.foreground : colors.subtle}
            icon={checked ? CheckmarkCircle02Icon : CircleIcon}
            size={CHECK_SIZE}
            strokeWidth={1.6}
        />
    );
}

function PlanRowView({
    checked,
    detail,
    onPress,
    row,
}: {
    checked: boolean;
    detail: string;
    onPress: () => void;
    row: PlanRow;
}) {
    const t = useTranslation();
    const stacked = useAccessibilityTextSize();
    const { shown, spoken } = useOriMoney();
    const name = rowName(row, t);
    // The one problem a tap settles.
    const unfiled = row.problem?.kind === "needsCategory" ? row.problem.draft : null;
    const amounts = row.write === null ? unfiled && [unfiled] : amountsOf(row.write);
    if (amounts === null) {
        return (
            <View accessibilityLabel={`${name}, ${detail}`} accessible className="min-h-[60px] justify-center py-3">
                <Text className="text-body text-muted font-sans-semibold" numberOfLines={2}>
                    {name}
                </Text>
                <Text className="text-footnote text-danger">{detail}</Text>
            </View>
        );
    }
    const written = (format: typeof shown) => amounts.map(({ amount, currency }) => format(amount, currency));
    return (
        <Pressable
            accessibilityLabel={[name, detail, written(spoken).join(" → ")].filter(Boolean).join(", ")}
            accessibilityRole={unfiled === null ? "checkbox" : "button"}
            accessibilityState={unfiled === null ? { checked } : undefined}
            className="min-h-[60px] flex-row items-center gap-3 py-3 active:opacity-60"
            onPress={onPress}
        >
            <Check checked={checked} />
            <View className={cn("min-w-0 flex-1", stacked ? "gap-1" : "flex-row items-center gap-3")}>
                <View className={cn(stacked ? "self-stretch" : "min-w-0 flex-1")}>
                    <Text
                        className={cn("text-body font-sans-semibold", checked ? "text-foreground" : "text-muted")}
                        numberOfLines={2}
                    >
                        {name}
                    </Text>
                    <Text className={cn("text-footnote", unfiled === null ? "text-muted" : "text-danger")}>
                        {detail}
                    </Text>
                </View>
                <Text
                    className={cn(
                        "text-body font-sans-semibold tabular-nums",
                        checked ? "text-foreground" : "text-muted",
                        // Two long amounts break at the arrow, and still leave the name its half.
                        stacked ? "self-end" : "max-w-[50%] text-right"
                    )}
                >
                    {written(shown).join(" → ")}
                </Text>
            </View>
        </Pressable>
    );
}

/** What a set of deletes takes out, in each currency. Expenses and income never add up to one number. */
function totalsOf(plan: ReadPlan) {
    const items = chosenWrites(plan).flatMap((write) => (write.do === "delete" ? [write.item] : []));
    const kinds = new Set(items.map((item) => (item.kind === "entry" ? item.income : null)));
    if (items.length < 2 || kinds.size !== 1) {
        return [];
    }
    const byCurrency = new Map<string, number>();
    for (const { amount, currency } of items) {
        byCurrency.set(currency, roundMoney((byCurrency.get(currency) ?? 0) + amount, minorUnitsFor(currency)));
    }
    return [...byCurrency];
}

export function OriPlan({
    onPressRow,
    plan,
    zone,
}: {
    onPressRow: (key: string) => void;
    plan: ReadPlan;
    zone: LedgerZone;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const db = useDatabase();
    const now = new Date(useNow());
    const haptics = useHaptics();
    const { shown } = useOriMoney();
    const { choices, rows } = plan;
    const title = planTitle(plan, t);
    const deletes = onlyDeletes(rows);
    const wording = { db, dayOf: (date: Date) => formatRelativeDay(date, now, language, zone), deletes, t };
    const totals = deletes ? totalsOf(plan) : [];
    useMirror([title], ([next]) => {
        AccessibilityInfo.announceForAccessibility(next);
        return undefined;
    });
    return (
        <View>
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground pb-2 text-[22px] leading-[27px] tracking-[-0.4px]"
            >
                {title}
            </Text>
            {rows.map((row, index) => (
                <Animated.View
                    className={cn(index > 0 && "border-border border-t")}
                    entering={rowIn(index)}
                    key={row.key}
                >
                    <PlanRowView
                        checked={isChosen(row, choices)}
                        detail={row.write === null ? problemText(row.problem, t) : detailOf(row.write, wording)}
                        onPress={() => {
                            haptics("selection");
                            onPressRow(row.key);
                        }}
                        row={row}
                    />
                </Animated.View>
            ))}
            {totals.length === 0 ? null : (
                <View className="border-border min-h-[56px] flex-row items-center justify-between gap-3 border-t py-3">
                    <Text className="text-body text-foreground font-sans-medium">{t("voice.plan.total")}</Text>
                    <Text className="text-body text-foreground font-sans-bold shrink text-right tabular-nums">
                        {totals.map(([currency, amount]) => shown(amount, currency)).join(" + ")}
                    </Text>
                </View>
            )}
        </View>
    );
}
