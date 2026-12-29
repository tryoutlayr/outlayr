import type { BottomSheetModal } from "@expo/ui/community/bottom-sheet";
import ArrowRight01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { draftSchedule, upfrontOf } from "@outlayr/money/installment-draft";
import type { InstallmentDraft } from "@outlayr/money/installment-draft";
import type { ScheduledInstallment } from "@outlayr/money/installments";
import { zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useRef, useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";

import { CategoryPickerSheet } from "@/components/category-picker-sheet";
import { OriDateSheet } from "@/components/ori/ori-date-sheet";
import { TagPickerSheet } from "@/components/tag-picker-sheet";
import { ROUNDED, Text, TextInput } from "@/components/text";
import { createTagEntry } from "@/components/transaction-form/entry-flows";
import { InstallmentsSheet } from "@/components/transaction-form/installments-sheet";
import { MAX_NAME_LENGTH } from "@/components/transaction-form/stage/step-merchant";
import { useDatabase } from "@/contexts/local-data-context";
import type { Account } from "@/data/accounts-core";
import type { Category } from "@/data/categories-core";
import { useLedgerZone } from "@/data/ledger-zone";
import { useTags } from "@/data/tags";
import { useNow } from "@/data/use-now";
import type { Database } from "@/db/client";
import { formatChargeDate, formatTargetDate } from "@/domain/dates";
import type { InstallmentSeed } from "@/domain/installment-scan";
import { formatAmount } from "@/domain/money";
import { normalizeTagName } from "@/domain/tags";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useLatest } from "@/lib/lifecycle";
import type { TagPicks } from "@/state/entry-commit";
import { useColors } from "@/theme/use-colors";

interface NewPurchasePlanProps {
    account: Account;
    amount: number;
    category: Category | null;
    db: Database;
    draft: InstallmentDraft;
    /** Set while changing a saved purchase, whose payments stay as they are. */
    editing?: PlanEditing;
    funding: readonly Account[];
    name: string;
    onCategory: (category: Category) => void;
    onContentHeight: (height: number) => void;
    onDraft: (draft: InstallmentDraft) => void;
    onName: (name: string) => void;
    /** Left out for a saved purchase, whose own entry holds its date. */
    onPurchaseDay?: (day: Date) => void;
    onSave: () => void;
    onTags: (tags: TagPicks) => void;
    problem: string | null;
    purchaseDay: Date;
    saving: boolean;
    tags: TagPicks;
}

export interface PlanEditing {
    /** The day of the last payment that stays; the next one cannot come before it. */
    earliest: Date;
    fees: InstallmentSeed["fees"];
    onPrice: () => void;
    /** Installments already paid, the upfront left out. */
    paid: number;
    price: string;
    problem: string | null;
    schedule: readonly ScheduledInstallment[] | null;
}

interface PlanSummary {
    count: number;
    each: string;
    every: string;
    /** True when the scheduled payments do not all share one amount. */
    mixed: boolean;
    t: TranslateFn;
    today: string | null;
}

function planSummary({ count, each, every, mixed, t, today }: PlanSummary): string {
    if (mixed) {
        return today === null
            ? `${t("installments.new.terms.plain", { count })} · ${every}`
            : t("installments.new.summary.mixed", { count, every, today });
    }
    return today === null
        ? t("installments.new.summary.plain", { count, each, every })
        : t("installments.new.summary", { count, each, every, today });
}

export function NewPurchasePlan({
    account,
    amount,
    category,
    db,
    draft,
    editing,
    funding,
    name,
    onCategory,
    onContentHeight,
    onDraft,
    onName,
    onPurchaseDay,
    onSave,
    onTags,
    problem,
    purchaseDay,
    saving,
    tags,
}: NewPurchasePlanProps) {
    const t = useTranslation();
    const { language } = useLanguage();
    const colors = useColors();
    const sheetRef = useRef<BottomSheetModal>(null);
    const categoryRef = useRef<BottomSheetModal>(null);
    const tagsRef = useRef<BottomSheetModal>(null);
    const nowMs = useNow();
    const allTags = useTags(db);
    const tagNames = [
        ...allTags.filter((tag) => tags.tagIds.includes(tag.id)).map((tag) => tag.name),
        ...tags.pendingNames,
    ];
    // Creating a tag takes a write, and another may be picked before it lands.
    const latestTags = useLatest(tags);
    const { currency } = account;
    const zone = useLedgerZone(useDatabase());
    const schedule = editing ? editing.schedule : draftSchedule(draft, amount, purchaseDay, currency, zone);
    const upfront = editing ? 0 : upfrontOf(draft, amount, currency);
    const { startOfLocalDay } = zonedCalendar(zone);
    const boughtToday = startOfLocalDay(purchaseDay.getTime()) === startOfLocalDay(nowMs);
    const paid = editing?.paid ?? draft.paidBefore;
    const installments = schedule?.filter((row) => row.sequence > (editing?.paid ?? 0)) ?? [];
    const [first] = installments;
    const each = draft.each ?? first?.amount ?? 0;
    const sameEach = first !== undefined && installments.every((row) => row.amount === first.amount);
    const from = funding.find((row) => row.id === draft.upfrontAccountId) ?? null;
    const money = (value: number) => formatAmount(value, currency, true, language);
    const summary = planSummary({
        count: editing && installments.length > 0 ? installments.length : draft.count,
        each: money(each),
        every: t(`installments.every.${draft.every}`),
        mixed: !sameEach,
        t,
        today: upfront > 0 && boughtToday ? money(upfront) : null,
    });
    const present = () => sheetRef.current?.present();
    const submit = () => {
        // A saved purchase can have no category, and changing its plan is no reason to ask for one.
        if (category === null && !editing) {
            categoryRef.current?.present();
            return;
        }
        onSave();
    };

    return (
        <KeyboardAvoidingView behavior="padding" className="bg-background flex-1" enabled={Platform.OS === "android"}>
            {/* react-native-screens resizes a ScrollView on a formSheet's first-child chain to the whole sheet. */}
            <View collapsable={false} />
            <ScrollView
                automaticallyAdjustKeyboardInsets
                className="flex-1"
                contentContainerClassName="px-5 pb-safe-offset-10"
                contentInsetAdjustmentBehavior="automatic"
                keyboardShouldPersistTaps="handled"
                onContentSizeChange={(_, height) => onContentHeight(height)}
                showsVerticalScrollIndicator={false}
            >
                <Pressable
                    accessibilityRole="button"
                    className="border-border border-b py-3.5 active:opacity-60"
                    onPress={present}
                >
                    <Text className={`text-body ${schedule === null ? "text-expense" : "text-foreground"}`}>
                        {schedule === null ? (editing?.problem ?? t("installments.nothingLeft")) : summary}
                    </Text>
                </Pressable>
                {editing ? (
                    <FieldRow label={t("installments.new.total")} onPress={editing.onPrice} value={editing.price} />
                ) : null}

                {schedule?.map((row) => (
                    <PlanRow
                        zone={zone}
                        editing={editing !== undefined}
                        from={from}
                        key={row.sequence}
                        money={money}
                        onPress={present}
                        paid={row.sequence <= paid && (editing !== undefined || row.sequence > 0)}
                        paidToday={editing === undefined && boughtToday && row.sequence === 0}
                        purchaseDay={purchaseDay}
                        row={row}
                    />
                ))}

                <View className="pt-6">
                    {onPurchaseDay ? (
                        <PurchaseDayRow nowMs={nowMs} onChange={onPurchaseDay} value={purchaseDay} zone={zone} />
                    ) : null}
                    <View className="border-border border-b py-3">
                        <Text className="text-footnote text-muted">{t("installments.new.name")}</Text>
                        <TextInput
                            accessibilityLabel={t("installments.new.name")}
                            autoCapitalize="words"
                            autoCorrect={false}
                            clearButtonMode="while-editing"
                            maxLength={MAX_NAME_LENGTH}
                            onChangeText={onName}
                            placeholder={t("installments.new.name")}
                            placeholderTextColor={colors.muted}
                            returnKeyType="done"
                            testID="installment-name"
                            style={{
                                color: colors.foreground,
                                fontFamily: ROUNDED,
                                fontSize: 17,
                                padding: 0,
                                paddingTop: 4,
                            }}
                            value={name}
                        />
                    </View>
                    <FieldRow
                        label={t("installments.new.category")}
                        onPress={() => categoryRef.current?.present()}
                        value={category?.name ?? null}
                    />
                    <FieldRow
                        label={t("transaction.tags.title")}
                        onPress={() => tagsRef.current?.present()}
                        value={tagNames.length === 0 ? null : tagNames.join(", ")}
                    />
                </View>

                {problem === null ? null : <Text className="text-expense text-subtitle pt-4">{problem}</Text>}

                <Pressable
                    accessibilityRole="button"
                    accessibilityState={{ disabled: saving }}
                    className="bg-tint mt-8 min-h-[48px] items-center justify-center rounded-[14px] px-4 py-2 active:opacity-80"
                    disabled={saving}
                    onPress={submit}
                    style={{ opacity: saving ? 0.6 : 1 }}
                >
                    <Text className="font-sans-semibold text-callout text-accent-foreground text-center">
                        {t("common.save")}
                    </Text>
                </Pressable>
            </ScrollView>

            <InstallmentsSheet
                accounts={funding}
                currency={currency}
                draft={draft}
                editing={editing && { paid: editing.paid, problem: editing.problem }}
                entryRateMissing={false}
                fees={editing?.fees ?? []}
                onChange={onDraft}
                price={amount}
                purchaseDay={editing?.earliest ?? purchaseDay}
                ref={sheetRef}
                schedule={schedule}
            />
            <CategoryPickerSheet
                db={db}
                income={false}
                onSelect={(picked) => {
                    categoryRef.current?.dismiss();
                    onCategory(picked);
                }}
                ref={categoryRef}
                selectedId={category?.id ?? null}
            />
            <TagPickerSheet
                onCreate={(created) =>
                    createTagEntry(db, created, (id) => {
                        const { pendingNames, tagIds } = latestTags.current;
                        onTags({
                            pendingNames: pendingNames.filter((pending) => normalizeTagName(pending) !== created),
                            tagIds: [...tagIds, id],
                        });
                    })
                }
                onToggle={(id) =>
                    onTags({
                        ...tags,
                        tagIds: tags.tagIds.includes(id)
                            ? tags.tagIds.filter((tagId) => tagId !== id)
                            : [...tags.tagIds, id],
                    })
                }
                pendingTagNames={tags.pendingNames}
                ref={tagsRef}
                selected={tags.tagIds}
                tags={allTags}
            />
        </KeyboardAvoidingView>
    );
}

function PurchaseDayRow({
    nowMs,
    onChange,
    value,
    zone,
}: {
    nowMs: number;
    onChange: (day: Date) => void;
    value: Date;
    zone: LedgerZone;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const [picking, setPicking] = useState(false);
    return (
        <>
            <FieldRow
                label={t("installments.new.purchaseDate")}
                onPress={() => setPicking(true)}
                value={formatTargetDate(value, language, zone)}
            />
            <OriDateSheet
                onChange={onChange}
                onClose={() => setPicking(false)}
                open={picking}
                range={{ end: new Date(nowMs) }}
                value={value}
                zone={zone}
            />
        </>
    );
}

function PlanRow({
    zone,
    editing,
    from,
    money,
    onPress,
    paid,
    paidToday,
    purchaseDay,
    row,
}: {
    editing: boolean;
    from: Account | null;
    money: (value: number) => string;
    onPress: () => void;
    paid: boolean;
    paidToday: boolean;
    purchaseDay: Date;
    zone: LedgerZone;
    row: ScheduledInstallment;
}) {
    const t = useTranslation();
    const { language } = useLanguage();
    const date = formatChargeDate(row.dueDate, purchaseDay, language, zone);
    let title = t("installments.new.payment", { n: row.sequence });
    if (row.sequence === 0) {
        title = t(paidToday ? "installments.new.paidToday" : "installments.upfront");
    }
    const source =
        from === null ? t("installments.notFromAccount") : t("installments.new.fromAccount", { account: from.name });
    return (
        <Pressable
            accessibilityRole="button"
            className="border-border flex-row items-center gap-3 border-b py-3 active:opacity-60"
            onPress={onPress}
        >
            <View className="flex-1 gap-0.5">
                <Text className="text-body text-foreground">{title}</Text>
                <Text className="text-muted text-subtitle leading-snug">
                    {[date, row.sequence === 0 && !editing ? source : null, paid ? t("installments.paid") : null]
                        .filter(Boolean)
                        .join(" · ")}
                </Text>
            </View>
            <Text className="text-body text-foreground tabular-nums">{money(row.amount)}</Text>
        </Pressable>
    );
}

function FieldRow({ label, onPress, value }: { label: string; onPress: () => void; value: string | null }) {
    const colors = useColors();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityValue={value === null ? undefined : { text: value }}
            className="border-border flex-row items-center gap-3 border-b py-3.5 active:opacity-60"
            onPress={onPress}
        >
            <Text className="text-body text-foreground flex-1">{label}</Text>
            {value === null ? null : (
                <Text className="text-body text-muted shrink" numberOfLines={1}>
                    {value}
                </Text>
            )}
            <HugeiconsIcon color={colors.subtle} icon={ArrowRight01Icon} size={16} strokeWidth={2.2} />
        </Pressable>
    );
}
