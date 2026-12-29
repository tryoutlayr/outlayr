import type { MenuComponentRef } from "@expo/ui/community/menu";
import ArrowDown01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowDown01Icon";
import ArrowUp01Icon from "@hugeicons-pro/core-stroke-rounded/ArrowUp01Icon";
import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { Fragment, use, useRef, useState } from "react";
import { Pressable, View } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { AmountsHiddenContext } from "@/components/amount-text";
import { Eyebrow, PARENT_TILE } from "@/components/category-list-chrome";
import { RowMenu } from "@/components/row-menu";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { DebtsScreenOverview, useDebtsOverview } from "@/data/debts";
import { useLedgerZone } from "@/data/ledger-zone";
import type { PayoffLine } from "@/data/payoff-plans";
import { useNow } from "@/data/use-now";
import { formatSignedAmount } from "@/domain/account-display";
import { formatAmount } from "@/domain/money";
import { useLanguage, useTranslation } from "@/i18n/context";
import { useListSelection } from "@/navigation/list-detail";
import { debtSubtitle, payoffRowWording, planBalanceWording } from "@/screens/debts/debts-wording";
import type { DebtSubtitle } from "@/screens/debts/debts-wording";
import { PayoffBar } from "@/screens/debts/payoff-line";
import { useNewDebtItems } from "@/screens/debts/use-new-debt-items";
import { TILE_WASH_OPACITY, withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { comingBackTotal, goingOutRows } from "./going-out-rows";
import { AddInstallmentRow } from "./installment-list";
import { installmentRow, openInstallments } from "./installment-rows";
import type { InstallmentWording } from "./installment-rows";
import { PushedDebts } from "./pushed-debts";

type DebtListRow = DebtsScreenOverview["youOwe"][number];

interface SectionsProps {
    currency: string;
    debts: ReturnType<typeof useDebtsOverview>;
}

const PRESSED_ALPHA = 0.1;
const TILE_RADIUS = 10;
const ADD_GLYPH = 18;
const TEXT_LEADING = 16 + PARENT_TILE + 16;
/** The selected row's fill, matching the Categories split's selected budget. */
const SELECTED_ROW = "bg-surface-secondary";

/** Every row opens its account, which for a person is the person detail. */
export function DebtSections({ currency, debts }: SectionsProps) {
    const router = useRouter();
    const t = useTranslation();
    const colors = useColors();
    const { language } = useLanguage();
    const { showCents } = useDisplaySettings().state;
    const hidden = use(AmountsHiddenContext);
    const nowMs = useNow();
    const zone = useLedgerZone(useDatabase());
    const [settledOpen, setSettledOpen] = useState(false);
    const format = (amount: number) => formatSignedAmount(amount, currency, showCents, language);

    const open = (id: string) => router.push({ params: { accountId: id }, pathname: "/accounts/[accountId]" });

    const wording = { currency, language, showCents, t, zone };
    const goingOut = goingOutRows(debts);
    const row = (item: DebtListRow, sign?: "+" | "−") => {
        const subtitle = debtSubtitle(item, debts, wording);
        const line = debts.payoff.get(item.id);
        const plan = payoffRowWording(item, line, currency, hidden, nowMs, wording);
        const paidOff = subtitle.text === null && plan !== null && "paidOff" in plan ? plan.paidOff : null;
        const { gap, own } = planBalanceWording(item, debts, wording);
        return (
            <DebtRow
                currency={currency}
                format={format}
                gap={gap}
                key={item.id}
                onOpen={open}
                own={own}
                plan={line && plan && "date" in plan ? { ...plan, line } : null}
                row={item}
                sign={sign}
                subtitle={paidOff ?? subtitle.text}
                tone={paidOff === null ? subtitle.tone : "paidOff"}
            />
        );
    };

    const header = (title: string, total: string) => (
        <View className="flex-row items-center px-4 pt-4 pb-2">
            <Eyebrow colors={colors}>{title}</Eyebrow>
            <View className="flex-1" />
            <Eyebrow colors={colors}>{total}</Eyebrow>
        </View>
    );

    // Always shown for Add a debt, so an empty or credit-only list keeps a blank total, not "−$0.00".
    const owing = debts.youOweTotal;
    return (
        <>
            {debts.owedToYou.length === 0 ? null : (
                <>
                    {header(
                        t("accounts.section.comingBack"),
                        `+${formatAmount(comingBackTotal(debts.owedToYou), currency, showCents, language)}`
                    )}
                    {debts.owedToYou.map((item) => row(item, "+"))}
                </>
            )}
            <PushedDebts currency={currency} />
            {header(
                t("accounts.section.goingOut"),
                owing > 0 ? `−${formatAmount(owing, currency, showCents, language)}` : ""
            )}
            {/* An overpaid card sits here with a negative amount: its credit reads as money coming back. */}
            {goingOut.map((item) => (
                <Fragment key={item.id}>
                    {row(item, item.amount < 0 ? "+" : "−")}
                    {debts.installments.has(item.id) ? (
                        <AccountPlans
                            account={item.account}
                            colors={colors}
                            debts={debts}
                            wording={{ ...wording, nowMs }}
                        />
                    ) : null}
                </Fragment>
            ))}
            <AddDebtRow />
            {debts.installments.size > 0 ? <AddInstallmentRow /> : null}
            {debts.settled.length > 0 ? (
                <>
                    <SettledToggle
                        count={debts.settled.length}
                        onToggle={() => setSettledOpen((current) => !current)}
                        open={settledOpen}
                    />
                    {settledOpen ? debts.settled.map((item) => row(item)) : null}
                </>
            ) : null}
        </>
    );
}

function AddDebtRow() {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const items = useNewDebtItems();
    const menu = useRef<MenuComponentRef>(null);
    const prompt = t("debts.add.prompt");
    const hint = t("debts.add.hint");

    return (
        <Pressable
            accessibilityLabel={`${prompt}, ${hint}`}
            accessibilityRole="button"
            android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
            className="border-m3-outline-variant bg-m3-surface min-h-18 flex-row items-center gap-4 border-b px-4 py-2"
            onPress={() => menu.current?.show()}
        >
            <View
                className="items-center justify-center"
                style={{
                    backgroundColor: withAlpha(m3.primary, TILE_WASH_OPACITY),
                    borderRadius: TILE_RADIUS,
                    height: PARENT_TILE,
                    width: PARENT_TILE,
                }}
            >
                <HugeiconsIcon color={m3.primary} icon={PlusSignIcon} size={ADD_GLYPH} />
            </View>
            <View className="flex-1">
                <Text className="text-body text-m3-primary" numberOfLines={1}>
                    {prompt}
                </Text>
                <Text className="text-caption text-m3-on-surface-variant" numberOfLines={1}>
                    {hint}
                </Text>
            </View>
            <RowMenu items={items} leading={TEXT_LEADING} ref={menu} />
        </Pressable>
    );
}

function SettledToggle({ count, onToggle, open }: { count: number; onToggle: () => void; open: boolean }) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: open }}
            android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
            className="border-m3-outline-variant mt-4 min-h-14 flex-row items-center gap-4 border-b px-4"
            onPress={onToggle}
        >
            <Text className="text-body text-m3-on-surface-variant flex-1">{t("debts.settled", { count })}</Text>
            <HugeiconsIcon color={m3.onSurfaceVariant} icon={open ? ArrowUp01Icon : ArrowDown01Icon} size={20} />
        </Pressable>
    );
}

interface DebtRowProps {
    currency: string;
    format: (amount: number) => string;
    gap: string | null;
    onOpen: (id: string) => void;
    own: string | null;
    plan: { a11y: string; date: string; line: PayoffLine; overdue: boolean } | null;
    row: DebtListRow;
    sign?: "+" | "−";
    subtitle: string | null;
    tone: DebtSubtitle["tone"] | "paidOff";
}

const SUBTITLE_TONE = {
    due: "text-m3-primary",
    income: "text-income",
    muted: "text-m3-on-surface-variant",
    overdue: "text-m3-error",
    paidOff: "text-income",
} as const;

function DebtRow({ currency, format, gap, onOpen, own, plan, row, sign, subtitle, tone }: DebtRowProps) {
    const m3 = useMaterialColors();
    const selection = useListSelection();
    const { account } = row;
    const selected = selection !== null && selection.selectedId === account.id;
    const amount = format(Math.abs(row.amount));

    return (
        <Pressable
            accessibilityLabel={[account.name, plan?.a11y, subtitle, gap, own].filter(Boolean).join(", ")}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            accessibilityValue={{ text: `${sign ?? ""}${amount}` }}
            android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
            className={cn(
                "border-m3-outline-variant bg-m3-surface min-h-18 flex-row items-center gap-4 border-b px-4 py-2",
                selected && SELECTED_ROW
            )}
            onPress={() => (selection === null ? onOpen(account.id) : selection.select(account.id))}
        >
            <AccountTile account={account} size={PARENT_TILE} />
            <View className="flex-1">
                <Text className="text-body text-m3-on-surface" numberOfLines={1}>
                    {account.name}
                </Text>
                {plan === null ? null : (
                    <View className="flex-row items-center gap-2">
                        <View className="flex-1">
                            <PayoffBar line={plan.line} />
                        </View>
                        <Text
                            className={`text-caption tabular-nums ${plan.overdue ? "text-m3-error" : "text-m3-on-surface-variant"}`}
                            numberOfLines={1}
                        >
                            {plan.date}
                        </Text>
                    </View>
                )}
                {subtitle === null ? null : (
                    <Text className={`text-caption ${SUBTITLE_TONE[tone]}`} numberOfLines={2}>
                        {subtitle}
                    </Text>
                )}
                {gap === null ? null : (
                    <Text className="text-caption text-m3-on-surface" numberOfLines={2}>
                        {gap}
                    </Text>
                )}
            </View>
            <View className="items-end">
                <View className="flex-row items-center gap-2">
                    {row.exact ? null : (
                        <Text className="font-sans-semibold text-label text-m3-on-surface-variant">{`${currency}?`}</Text>
                    )}
                    <Text
                        className={`text-body font-sans-medium tabular-nums ${sign === "+" ? "text-income" : "text-m3-on-surface"}`}
                        numberOfLines={1}
                    >
                        {sign ?? ""}
                        {amount}
                    </Text>
                </View>
                {own === null ? null : (
                    <Text className="text-caption text-m3-on-surface-variant" numberOfLines={1}>
                        {own}
                    </Text>
                )}
            </View>
        </Pressable>
    );
}

function AccountPlans({
    account,
    colors,
    debts,
    wording,
}: {
    account: DebtListRow["account"];
    colors: ReturnType<typeof useColors>;
    debts: DebtsScreenOverview;
    wording: InstallmentWording;
}) {
    const router = useRouter();
    const m3 = useMaterialColors();
    const orders = debts.installments.get(account.id);
    const entries = orders === undefined ? [] : openInstallments(orders.open, [account]);
    return (
        <>
            <View className="pt-3 pr-4 pb-1" style={{ paddingLeft: TEXT_LEADING }}>
                <Eyebrow colors={colors}>{wording.t("installments.comingUp")}</Eyebrow>
            </View>
            {entries.map((entry) => {
                const line = installmentRow(entry, wording, { provider: false });
                return (
                    <Pressable
                        accessibilityLabel={`${line.title}, ${line.progress}, ${line.when}`}
                        accessibilityRole="button"
                        accessibilityValue={{ text: line.amount }}
                        android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                        className="border-m3-outline-variant bg-m3-surface min-h-14 flex-row items-center gap-4 border-b py-2 pr-4"
                        key={entry.id}
                        onPress={() =>
                            router.push({
                                params: { planId: entry.id },
                                pathname: "/installments/[planId]",
                            })
                        }
                        style={{ paddingLeft: TEXT_LEADING }}
                    >
                        <View className="flex-1">
                            <Text className="text-body text-m3-on-surface" numberOfLines={1}>
                                {line.title}
                            </Text>
                            <Text className="text-caption text-m3-on-surface-variant" numberOfLines={1}>
                                {line.progress}
                            </Text>
                        </View>
                        <View className="items-end">
                            <Text
                                className="font-sans-medium text-body text-m3-on-surface tabular-nums"
                                numberOfLines={1}
                            >
                                {line.amount}
                            </Text>
                            <Text
                                className={
                                    line.overdue
                                        ? "text-caption text-m3-error"
                                        : "text-caption text-m3-on-surface-variant"
                                }
                                numberOfLines={1}
                            >
                                {line.when}
                            </Text>
                        </View>
                    </Pressable>
                );
            })}
        </>
    );
}
