import CheckmarkCircle02Icon from "@hugeicons-pro/core-solid-rounded/CheckmarkCircle02Icon";
import CircleIcon from "@hugeicons-pro/core-stroke-rounded/CircleIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { roundMoney } from "@outlayr/money/round";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import type { ReactNode } from "react";
import { AccessibilityInfo, Pressable, View } from "react-native";
import Animated, { FadeIn, ReduceMotion } from "react-native-reanimated";

import { AccountTile } from "@/components/account-tile";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDatabase } from "@/contexts/local-data-context";
import { useNow } from "@/data/use-now";
import { formatRelativeDay } from "@/domain/dates";
import { minorUnitsFor } from "@/domain/money";
import type { Brand } from "@/domain/ori-brand";
import { addsAccount, chosenWrites, isChosen, lacksAnswer, onlyQuestion } from "@/domain/ori-plan";
import type { PlanRow, ReadPlan } from "@/domain/ori-plan";
import {
    LARGEST_TITLE_FONT_SCALE,
    useAccessibilityTextSize,
    useCappedLineHeight,
} from "@/hooks/use-accessibility-text-size";
import { useMerchantMark } from "@/hooks/use-merchant-mark";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { DISSOLVE_MS } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { OriFieldRow } from "./ori-card";
import { amountsOf, detailOf, newAccountDetail, problemText, rowName } from "./plan-wording";
import type { NewAccount } from "./plan-wording";
import { useOriMoney } from "./use-ori-money";

const CHECK_SIZE = 24;
const TILE_SIZE = 36;
/** Brings the logo to 44 points across. */
const TILE_SLOP = 4;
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

const onlyAccounts = (rows: readonly PlanRow[]) => rows.length > 0 && rows.every(addsAccount);

export const planCount = (plan: ReadPlan) => chosenWrites(plan).length;

export function planTitle(plan: ReadPlan, t: TranslateFn): string {
    const asked = onlyQuestion(plan);
    if (asked !== null) {
        return t("voice.brand.ask", { name: asked.brand.name });
    }
    const count = planCount(plan);
    if (count === 0) {
        const asks = plan.rows.some(({ choice }) => choice !== null);
        const lacks = plan.rows.some(lacksAnswer);
        const empty = lacks ? "voice.plan.lacks" : "voice.plan.none";
        return t(asks ? "voice.plan.which" : empty);
    }
    if (onlyAccounts(plan.rows)) {
        return t("voice.plan.accountsToSave", { count });
    }
    return t(onlyDeletes(plan.rows) ? "voice.plan.toDelete" : "voice.plan.toSave", { count });
}

export function planAction(plan: ReadPlan, t: TranslateFn): string {
    const asked = onlyQuestion(plan);
    if (asked !== null) {
        return t("voice.brand.use", { name: asked.brand.name });
    }
    const count = planCount(plan);
    const deletes = onlyDeletes(plan.rows);
    if (onlyRemoves(plan.rows)) {
        return t("common.delete");
    }
    if (count === 0) {
        return t(deletes ? "common.delete" : "voice.action.save");
    }
    if (onlyAccounts(plan.rows)) {
        return t("voice.plan.saveAccounts", { count });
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

/** What the person can say about the brand of a new account. Null is none. */
export interface BrandHandlers {
    onChoose: (key: string) => void;
    onPick: (key: string, brand: Brand | null) => void;
}

const CHANGE_BRAND = "changeBrand";

function BrandTile({ mark, name, write }: { mark: string | null; name: string; write: NewAccount }) {
    return (
        <AccountTile
            account={{
                customColor: null,
                emoji: null,
                icon: null,
                imageColor: null,
                imageUri: mark,
                kind: write.kind,
                name,
            }}
            size={TILE_SIZE}
        />
    );
}

function PlanRowView({
    checked,
    detail,
    leading = null,
    onChangeBrand = null,
    onPress,
    row,
}: {
    checked: boolean;
    detail: string;
    leading?: ReactNode;
    /** The logo is inside the row, where a screen reader cannot land on it. */
    onChangeBrand?: (() => void) | null;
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
            accessibilityActions={
                onChangeBrand === null ? undefined : [{ label: t("voice.brand.change"), name: CHANGE_BRAND }]
            }
            accessibilityLabel={[name, detail, written(spoken).join(" → ")].filter(Boolean).join(", ")}
            accessibilityRole={unfiled === null ? "checkbox" : "button"}
            accessibilityState={unfiled === null ? { checked } : undefined}
            className="min-h-[60px] flex-row items-center gap-3 py-3 active:opacity-60"
            onAccessibilityAction={({ nativeEvent }) => {
                if (nativeEvent.actionName === CHANGE_BRAND) {
                    onChangeBrand?.();
                }
            }}
            onPress={onPress}
        >
            <Check checked={checked} />
            {leading}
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
                    // One amount never breaks in the middle, however large the text.
                    adjustsFontSizeToFit={stacked && amounts.length === 1}
                    className={cn(
                        "text-body font-sans-semibold tabular-nums",
                        checked ? "text-foreground" : "text-muted",
                        // Two long amounts break at the arrow, and still leave the name its half.
                        stacked ? "self-end" : "max-w-[50%] text-right"
                    )}
                    numberOfLines={stacked && amounts.length === 1 ? 1 : undefined}
                >
                    {written(shown).join(" → ")}
                </Text>
            </View>
        </Pressable>
    );
}

function AccountRowView({
    brands: { onChoose, onPick },
    checked,
    onPress,
    row,
    write,
}: {
    brands: BrandHandlers;
    checked: boolean;
    onPress: () => void;
    row: PlanRow;
    write: NewAccount;
}) {
    const t = useTranslation();
    const { brand, maybe } = write;
    const mark = useMerchantMark(null, brand?.domain ?? null);
    const choose = () => onChoose(row.key);
    return (
        <>
            <PlanRowView
                checked={checked}
                detail={newAccountDetail(write, mark === null ? null : (brand?.domain ?? null), t)}
                leading={
                    <Pressable accessible={false} className="active:opacity-60" hitSlop={TILE_SLOP} onPress={choose}>
                        <BrandTile mark={mark} name={row.name} write={write} />
                    </Pressable>
                }
                onChangeBrand={choose}
                onPress={onPress}
                row={row}
            />
            {maybe === null || !checked ? null : (
                <View className="pb-2 pl-[84px]">
                    <Text className="text-callout text-foreground font-sans-medium">
                        {t("voice.brand.ask", { name: maybe.name })}
                    </Text>
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-[44px] justify-center active:opacity-60"
                        onPress={() => onPick(row.key, maybe)}
                    >
                        <Text className="text-callout text-tint font-sans-semibold">
                            {t("voice.brand.use", { name: maybe.name })}
                        </Text>
                    </Pressable>
                    <Pressable
                        accessibilityRole="button"
                        className="min-h-[44px] justify-center active:opacity-60"
                        onPress={() => onPick(row.key, null)}
                    >
                        <Text className="text-callout text-muted font-sans-medium">
                            {t("voice.brand.keep", { name: row.name })}
                        </Text>
                    </Pressable>
                </View>
            )}
        </>
    );
}

/** The account as it would be with the brand, and the ways out of it. */
function BrandQuestion({
    asked: { brand, row },
    brands: { onChoose, onPick },
}: {
    asked: NonNullable<ReturnType<typeof onlyQuestion>>;
    brands: BrandHandlers;
}) {
    const t = useTranslation();
    const stacked = useAccessibilityTextSize();
    const { shown, spoken } = useOriMoney();
    const { write } = row;
    const mark = useMerchantMark(null, brand.domain);
    const detail = newAccountDetail(write, mark === null ? null : brand.domain, t);
    const amounts = amountsOf(write);
    const written = (format: typeof shown) => amounts.map(({ amount, currency }) => format(amount, currency)).join("");
    return (
        <>
            <View
                accessibilityLabel={[brand.name, detail, written(spoken)].join(", ")}
                accessible
                className="min-h-[60px] flex-row items-center gap-3 py-3"
            >
                <Pressable
                    accessible={false}
                    className="active:opacity-60"
                    hitSlop={TILE_SLOP}
                    onPress={() => onChoose(row.key)}
                >
                    <BrandTile mark={mark} name={brand.name} write={write} />
                </Pressable>
                <View className={cn("min-w-0 flex-1", stacked ? "gap-1" : "flex-row items-center gap-3")}>
                    <View className={cn(!stacked && "min-w-0 flex-1")}>
                        <Text className="text-body text-foreground font-sans-semibold" numberOfLines={2}>
                            {brand.name}
                        </Text>
                        <Text className="text-footnote text-muted">{detail}</Text>
                    </View>
                    <Text className="text-body text-foreground font-sans-semibold tabular-nums">{written(shown)}</Text>
                </View>
            </View>
            <View className="border-border border-t">
                <OriFieldRow label={t("voice.brand.other")} onPress={() => onChoose(row.key)} value="" />
            </View>
            <View className="border-border border-t">
                <OriFieldRow
                    label={t("voice.brand.keep", { name: row.name })}
                    onPress={() => onPick(row.key, null)}
                    value=""
                />
            </View>
        </>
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
    brands,
    onPressRow,
    plan,
    zone,
}: {
    brands: BrandHandlers;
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
    const asked = onlyQuestion(plan);
    const deletes = onlyDeletes(rows);
    const wording = { db, dayOf: (date: Date) => formatRelativeDay(date, now, language, zone), deletes, t };
    const totals = deletes ? totalsOf(plan) : [];
    useMirror([title], ([next]) => {
        AccessibilityInfo.announceForAccessibility(next);
        return undefined;
    });
    const lineHeight = useCappedLineHeight(27, LARGEST_TITLE_FONT_SCALE);
    return (
        <View>
            <Text
                accessibilityRole="header"
                className="font-sans-bold text-foreground pb-2 text-[22px] tracking-[-0.4px]"
                maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                style={{ lineHeight }}
            >
                {title}
            </Text>
            {rows.map((row, index) => {
                const press = {
                    checked: isChosen(row, choices),
                    onPress: () => {
                        haptics("selection");
                        onPressRow(row.key);
                    },
                };
                let line: ReactNode;
                if (asked !== null) {
                    line = <BrandQuestion asked={asked} brands={brands} />;
                } else if (addsAccount(row)) {
                    line = <AccountRowView {...press} brands={brands} row={row} write={row.write} />;
                } else {
                    line = (
                        <PlanRowView
                            {...press}
                            detail={row.write === null ? problemText(row.problem, t) : detailOf(row.write, wording)}
                            row={row}
                        />
                    );
                }
                return (
                    <Animated.View
                        className={cn(index > 0 && "border-border border-t")}
                        entering={rowIn(index)}
                        key={row.key}
                    >
                        {line}
                    </Animated.View>
                );
            })}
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
