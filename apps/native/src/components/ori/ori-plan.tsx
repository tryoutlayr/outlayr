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
import { getAccountById } from "@/data/accounts-core";
import { getCategoryById } from "@/data/categories-core";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { formatRelativeDay } from "@/domain/dates";
import { minorUnitsFor } from "@/domain/money";
import { chosenWrites, isChosen } from "@/domain/ori-plan";
import type { PlanProblem, PlanRow, PlanWrite, ReadPlan, SavedOriItem } from "@/domain/ori-plan";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useMirror } from "@/lib/lifecycle";
import { useHaptics } from "@/lib/use-haptics";
import { DISSOLVE_MS } from "@/theme/motion";
import { useColors } from "@/theme/use-colors";

import { scheduleLabel } from "./ori-card";
import { useOriMoney } from "./use-ori-money";

const CHECK_SIZE = 24;
/** Each row lands a beat after the one above, up to the ones a screen holds. */
const STAGGER_MS = 35;
const STAGGERED_ROWS = 8;

const rowIn = (index: number) =>
    FadeIn.delay(Math.min(index, STAGGERED_ROWS) * STAGGER_MS)
        .duration(DISSOLVE_MS)
        .reduceMotion(ReduceMotion.Never);

const PROBLEM_KEY = {
    byHand: "voice.plan.problem.byHand",
    incomplete: "voice.plan.problem.incomplete",
    needsCategory: "voice.plan.problem.needsCategory",
    notFound: "voice.plan.problem.notFound",
    same: "voice.plan.problem.same",
    tooMany: "voice.plan.problem.tooMany",
    unknownAccount: "voice.plan.problem.unknownAccount",
    unknownCategory: "voice.plan.problem.unknownCategory",
} as const satisfies Record<PlanProblem["kind"], string>;

const onlyDeletes = (rows: readonly PlanRow[]) =>
    rows.every(({ write }) => write === null || write.do === "delete") && rows.some(({ write }) => write !== null);

export const planCount = (plan: ReadPlan) => chosenWrites(plan).length;

export function planTitle(plan: ReadPlan, t: TranslateFn): string {
    const count = planCount(plan);
    if (count === 0) {
        const asks = plan.rows.some(({ choice }) => choice !== null);
        return t(asks ? "voice.plan.which" : "voice.plan.none");
    }
    return t(onlyDeletes(plan.rows) ? "voice.plan.toDelete" : "voice.plan.toSave", { count });
}

export function planAction(plan: ReadPlan, t: TranslateFn): string {
    const count = planCount(plan);
    const deletes = onlyDeletes(plan.rows);
    if (count === 0) {
        return t(deletes ? "common.delete" : "voice.action.save");
    }
    return t(deletes ? "voice.plan.delete" : "voice.plan.save", { count });
}

/** One amount, or the one there was and the one it becomes. */
function amountsOf(write: PlanWrite) {
    if (write.do !== "edit") {
        return [write.do === "add" ? write.draft : write.item];
    }
    const { item, patch } = write;
    const { amount = item.amount, currency = item.currency } = patch;
    return amount === item.amount && currency === item.currency ? [item] : [item, { amount, currency }];
}

interface Wording {
    db: Database;
    /** Said on a row only when the plan does other things too. */
    deletes: boolean;
    dayOf: (date: Date) => string;
    t: TranslateFn;
}

function kindLabel(kind: { income: boolean } | null, t: TranslateFn): string {
    if (kind === null) {
        return t("transfers.title");
    }
    return t(kind.income ? "common.income" : "common.expense");
}

const accountNameIn = (db: Database, id: string | null) =>
    id === null ? null : (getAccountById(db, id)?.name ?? null);
const categoryNameIn = (db: Database, id: string | null) =>
    id === null ? null : (getCategoryById(db, id)?.name ?? null);

const change = (was: string | null, now: string | null) => [was, now].filter(Boolean).join(" → ");

function itemAccount(item: SavedOriItem, db: Database): string | null {
    return item.kind === "entry" ? accountNameIn(db, item.accountId) : null;
}

/** What the row does beyond its name and amount. */
function detailOf(write: PlanWrite, { db, dayOf, deletes, t }: Wording): string {
    let said: (string | null)[];
    if (write.do === "add") {
        const { draft } = write;
        said =
            draft.kind === "transfer"
                ? [kindLabel(null, t), dayOf(draft.date), draft.details]
                : [
                      kindLabel(draft, t),
                      accountNameIn(db, draft.accountId),
                      draft.pendingCategory?.name ?? categoryNameIn(db, draft.categoryId),
                      dayOf(draft.date),
                      draft.recurrence === null ? null : scheduleLabel(t, draft.recurrence),
                      draft.details,
                  ];
    } else if (write.do === "delete") {
        const { item } = write;
        said = [deletes ? null : t("common.delete"), dayOf(item.date), itemAccount(item, db)];
    } else {
        const { item, patch } = write;
        const { accountId, categoryId, date, details, merchant } = patch;
        said = [
            date === undefined ? dayOf(item.date) : change(dayOf(item.date), dayOf(date)),
            merchant === undefined ? null : change(null, merchant),
            categoryId === undefined
                ? null
                : change(
                      item.kind === "entry" ? categoryNameIn(db, item.categoryId) : null,
                      categoryNameIn(db, categoryId)
                  ),
            accountId === undefined ? null : change(itemAccount(item, db), accountNameIn(db, accountId)),
            details ?? null,
        ];
    }
    return said.filter(Boolean).join(" · ");
}

function problemText(problem: PlanProblem, t: TranslateFn): string {
    return problem.kind === "unknownAccount" || problem.kind === "unknownCategory"
        ? t(PROBLEM_KEY[problem.kind], { name: problem.name })
        : t(PROBLEM_KEY[problem.kind]);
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
    const name = row.name || t("voice.answer.uncategorized");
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
