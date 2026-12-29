import { Button, HStack, Image, Menu, RNHostView, Section, Spacer, Text as SwiftText, VStack } from "@expo/ui/swift-ui";
import {
    accessibilityAddTraits,
    accessibilityElement,
    accessibilityLabel,
    accessibilityValue,
    background,
    fixedSize,
    font,
    foregroundStyle,
    frame,
    lineLimit,
    listRowBackground,
    listRowSeparator,
    monospacedDigit,
    onTapGesture,
    padding,
} from "@expo/ui/swift-ui/modifiers";
import { useRouter } from "expo-router";
import { Fragment, use, useState } from "react";
import { View } from "react-native";

import { AccountTile } from "@/components/account-tile";
import { AmountsHiddenContext } from "@/components/amount-text";
import { Eyebrow, PARENT_TILE } from "@/components/category-list-chrome";
import { LABEL, PARENT_NAME } from "@/components/category-list-swift";
import { groupedRows } from "@/components/native/styles";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import type { DebtsScreenOverview, useDebtsOverview } from "@/data/debts";
import { useLedgerZone } from "@/data/ledger-zone";
import type { PayoffLine } from "@/data/payoff-plans";
import { useNow } from "@/data/use-now";
import { formatSignedAmount } from "@/domain/account-display";
import { formatAmount } from "@/domain/money";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { hitArea, outline } from "@/lib/swift-ui-geometry";
import { useListSelection } from "@/navigation/list-detail";
import { debtSubtitle, payoffRowWording, planBalanceWording } from "@/screens/debts/debts-wording";
import { PayoffBar } from "@/screens/debts/payoff-line";
import { useNewDebtItems } from "@/screens/debts/use-new-debt-items";
import { TILE_WASH_OPACITY, withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import type { ThemeColors } from "@/theme/use-colors";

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

const SUBTITLE = font({ design: "rounded", textStyle: "subheadline" });
const AMOUNT = font({ design: "rounded", textStyle: "subheadline", weight: "medium" });
const APPROX = font({ design: "rounded", textStyle: "caption", weight: "semibold" });
const CHEVRON = font({ design: "rounded", textStyle: "footnote", weight: "semibold" });
const PLAN_DATE = font({ design: "rounded", textStyle: "footnote" });
const PLAN_NAME = font({ design: "rounded", textStyle: "body" });
const PLAN_PROGRESS = font({ design: "rounded", textStyle: "caption" });
const OWN_AMOUNT = font({ design: "rounded", textStyle: "footnote" });
const ADD_GLYPH = font({ design: "rounded", textStyle: "body", weight: "semibold" });
const TILE_RADIUS = 10;
const INDENT = PARENT_TILE + 12;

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
    const rowGround = groupedRows(colors);
    const format = (amount: number) => formatSignedAmount(amount, currency, showCents, language);

    const open = (id: string) => router.push({ params: { accountId: id }, pathname: "/accounts/[accountId]" });

    const wording = { currency, language, showCents, t, zone };
    const tones = { due: colors.tint, income: colors.income, muted: colors.muted, overdue: colors.expense };
    const goingOut = goingOutRows(debts);
    const row = (item: DebtListRow, sign?: "+" | "−") => {
        const subtitle = debtSubtitle(item, debts, wording);
        const line = debts.payoff.get(item.id);
        const plan = payoffRowWording(item, line, currency, hidden, nowMs, wording);
        const paidOff = subtitle.text === null && plan !== null && "paidOff" in plan ? plan.paidOff : null;
        const { gap, own } = planBalanceWording(item, debts, wording);
        return (
            <DebtRow
                colors={colors}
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
                subtitleColor={paidOff === null ? tones[subtitle.tone] : colors.income}
            />
        );
    };
    const header = (title: string, total: string) => (
        <HStack modifiers={[frame({ alignment: "leading", maxWidth: Number.POSITIVE_INFINITY })]} spacing={8}>
            <Eyebrow colors={colors}>{title}</Eyebrow>
            <Spacer />
            <Eyebrow colors={colors}>{total}</Eyebrow>
        </HStack>
    );

    // Always shown for Add a debt, so an empty or credit-only list keeps a blank total, not "−$0.00".
    const owing = debts.youOweTotal;
    return (
        <>
            {debts.owedToYou.length > 0 ? (
                <Section
                    header={header(
                        t("accounts.section.comingBack"),
                        `+${formatAmount(comingBackTotal(debts.owedToYou), currency, showCents, language)}`
                    )}
                    modifiers={[rowGround]}
                >
                    {debts.owedToYou.map((item) => row(item, "+"))}
                </Section>
            ) : null}
            <PushedDebts currency={currency} />
            <Section
                header={header(
                    t("accounts.section.goingOut"),
                    owing > 0 ? `−${formatAmount(owing, currency, showCents, language)}` : ""
                )}
                modifiers={[rowGround]}
            >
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
                <AddDebtRow colors={colors} />
                {debts.installments.size > 0 ? <AddInstallmentRow /> : null}
            </Section>
            {debts.settled.length > 0 ? (
                <Section modifiers={[rowGround]}>
                    <HStack
                        modifiers={[
                            hitArea(outline.rectangle()),
                            onTapGesture(() => setSettledOpen((current) => !current)),
                            accessibilityElement("combine"),
                            accessibilityAddTraits(["isButton"]),
                        ]}
                        spacing={12}
                    >
                        <SwiftText modifiers={[foregroundStyle(colors.muted)]}>
                            {t("debts.settled", { count: debts.settled.length })}
                        </SwiftText>
                        <Spacer />
                        <Image
                            color={colors.muted}
                            modifiers={[CHEVRON]}
                            systemName={settledOpen ? "chevron.down" : "chevron.right"}
                        />
                    </HStack>
                    {settledOpen ? debts.settled.map((item) => row(item)) : null}
                </Section>
            ) : null}
        </>
    );
}

function AddDebtRow({ colors }: { colors: ThemeColors }) {
    const t = useTranslation();
    const items = useNewDebtItems();

    return (
        <Menu
            label={
                <HStack modifiers={[hitArea(outline.rectangle())]} spacing={12}>
                    <Image
                        color={colors.tint}
                        modifiers={[
                            ADD_GLYPH,
                            frame({ height: PARENT_TILE, width: PARENT_TILE }),
                            background(
                                withAlpha(colors.tint, TILE_WASH_OPACITY),
                                outline.roundedRectangle({ cornerRadius: TILE_RADIUS })
                            ),
                        ]}
                        systemName="plus"
                    />
                    <VStack alignment="leading" spacing={1}>
                        <SwiftText modifiers={[PARENT_NAME, lineLimit(1), foregroundStyle(colors.tint)]}>
                            {t("debts.add.prompt")}
                        </SwiftText>
                        <SwiftText modifiers={[SUBTITLE, lineLimit(2), foregroundStyle(colors.muted)]}>
                            {t("debts.add.hint")}
                        </SwiftText>
                    </VStack>
                    <Spacer />
                </HStack>
            }
        >
            {items.map((item) => (
                <Button key={item.id} label={item.label} onPress={item.onPress} systemImage={item.icon} />
            ))}
        </Menu>
    );
}

interface DebtRowProps {
    colors: ThemeColors;
    currency: string;
    format: (amount: number) => string;
    gap: string | null;
    onOpen: (id: string) => void;
    own: string | null;
    plan: { a11y: string; date: string; line: PayoffLine; overdue: boolean } | null;
    row: DebtListRow;
    sign?: "+" | "−";
    subtitle: string | null;
    subtitleColor: string;
}

function DebtRow({
    colors,
    currency,
    format,
    gap,
    onOpen,
    own,
    plan,
    row,
    sign,
    subtitle,
    subtitleColor,
}: DebtRowProps) {
    const { account } = row;
    const selection = useListSelection();
    const selected = selection !== null && selection.selectedId === account.id;
    const stacked = useAccessibilityTextSize();
    const label = [account.name, plan?.a11y, subtitle, gap, own].filter(Boolean).join(", ");
    const amountColor = sign === "+" ? colors.income : LABEL;
    const amount = (
        <>
            {row.exact ? null : (
                <SwiftText modifiers={[APPROX, foregroundStyle(colors.subtle)]}>{`${currency}?`}</SwiftText>
            )}
            <SwiftText modifiers={[AMOUNT, monospacedDigit(), lineLimit(1), fixedSize(), foregroundStyle(amountColor)]}>
                {`${sign ?? ""}${format(Math.abs(row.amount))}`}
            </SwiftText>
        </>
    );
    const ownAmount =
        own === null ? null : (
            <SwiftText modifiers={[OWN_AMOUNT, ...(stacked ? [] : [lineLimit(1)]), foregroundStyle(colors.muted)]}>
                {own}
            </SwiftText>
        );
    // Beside the whole text column, the amount would squeeze these longer lines into wrapping.
    const paired = !stacked && (gap !== null || own !== null);
    const name = (
        <SwiftText modifiers={[PARENT_NAME, ...(stacked ? [] : [lineLimit(2)]), foregroundStyle(LABEL)]}>
            {account.name}
        </SwiftText>
    );
    const subtitleText =
        subtitle === null ? null : (
            <SwiftText modifiers={[SUBTITLE, ...(stacked ? [] : [lineLimit(2)]), foregroundStyle(subtitleColor)]}>
                {subtitle}
            </SwiftText>
        );

    return (
        <HStack
            modifiers={[
                hitArea(outline.rectangle()),
                ...(selected ? [listRowBackground(colors.surfaceSecondary)] : []),
                onTapGesture(() => (selection === null ? onOpen(account.id) : selection.select(account.id))),
                accessibilityElement("combine"),
                accessibilityAddTraits(selected ? ["isButton", "isSelected"] : ["isButton"]),
                accessibilityLabel(label),
                accessibilityValue(`${sign ?? ""}${format(Math.abs(row.amount))}`),
            ]}
            spacing={12}
        >
            <RNHostView matchContents>
                <View style={{ height: PARENT_TILE, width: PARENT_TILE }}>
                    <AccountTile account={account} size={PARENT_TILE} />
                </View>
            </RNHostView>
            <VStack alignment="leading" spacing={1}>
                {paired ? (
                    <HStack spacing={6}>
                        {name}
                        <Spacer />
                        {amount}
                    </HStack>
                ) : (
                    name
                )}
                {stacked ? (
                    <>
                        <HStack spacing={6}>{amount}</HStack>
                        {ownAmount}
                    </>
                ) : null}
                {plan === null ? null : (
                    <HStack modifiers={[frame({ maxWidth: Number.POSITIVE_INFINITY })]} spacing={8}>
                        <RNHostView matchContents={{ vertical: true }}>
                            <View>
                                <PayoffBar line={plan.line} />
                            </View>
                        </RNHostView>
                        <SwiftText
                            modifiers={[
                                PLAN_DATE,
                                monospacedDigit(),
                                ...(stacked ? [] : [lineLimit(1)]),
                                foregroundStyle(plan.overdue ? colors.expense : colors.muted),
                            ]}
                        >
                            {plan.date}
                        </SwiftText>
                    </HStack>
                )}
                {paired ? (
                    <HStack spacing={6}>
                        {subtitleText}
                        <Spacer />
                        {ownAmount}
                    </HStack>
                ) : (
                    subtitleText
                )}
                {gap === null ? null : (
                    <SwiftText modifiers={[SUBTITLE, ...(stacked ? [] : [lineLimit(2)]), foregroundStyle(LABEL)]}>
                        {gap}
                    </SwiftText>
                )}
            </VStack>
            {paired ? null : <Spacer />}
            {stacked || paired ? null : amount}
            {selection === null ? (
                <Image color={colors.muted} modifiers={[CHEVRON]} systemName="chevron.right" />
            ) : null}
        </HStack>
    );
}

function AccountPlans({
    account,
    colors,
    debts,
    wording,
}: {
    account: DebtListRow["account"];
    colors: ThemeColors;
    debts: DebtsScreenOverview;
    wording: InstallmentWording;
}) {
    const router = useRouter();
    const stacked = useAccessibilityTextSize();
    const orders = debts.installments.get(account.id);
    const entries = orders === undefined ? [] : openInstallments(orders.open, [account]);
    return (
        <>
            <HStack modifiers={[padding({ leading: INDENT }), listRowSeparator("hidden", "bottom")]} spacing={8}>
                <Eyebrow colors={colors}>{wording.t("installments.comingUp")}</Eyebrow>
            </HStack>
            {entries.map((entry) => {
                const line = installmentRow(entry, wording, { provider: false });
                return (
                    <HStack
                        key={entry.id}
                        modifiers={[
                            hitArea(outline.rectangle()),
                            padding({ leading: INDENT }),
                            onTapGesture(() =>
                                router.push({
                                    params: { planId: entry.id },
                                    pathname: "/installments/[planId]",
                                })
                            ),
                            accessibilityElement("combine"),
                            accessibilityAddTraits(["isButton"]),
                            accessibilityLabel(`${line.title}, ${line.progress}, ${line.when}`),
                            accessibilityValue(line.amount),
                        ]}
                        spacing={12}
                    >
                        {stacked ? (
                            <>
                                <VStack alignment="leading" spacing={1}>
                                    <SwiftText modifiers={[PLAN_NAME, foregroundStyle(LABEL)]}>{line.title}</SwiftText>
                                    <SwiftText modifiers={[PLAN_PROGRESS, foregroundStyle(colors.muted)]}>
                                        {line.progress}
                                    </SwiftText>
                                    <HStack spacing={6}>
                                        <SwiftText modifiers={[AMOUNT, monospacedDigit(), foregroundStyle(LABEL)]}>
                                            {line.amount}
                                        </SwiftText>
                                        <SwiftText
                                            modifiers={[
                                                PLAN_DATE,
                                                foregroundStyle(line.overdue ? colors.expense : colors.muted),
                                            ]}
                                        >
                                            {line.when}
                                        </SwiftText>
                                    </HStack>
                                </VStack>
                                <Spacer />
                            </>
                        ) : (
                            <>
                                <VStack alignment="leading" spacing={1}>
                                    <SwiftText modifiers={[PLAN_NAME, lineLimit(1), foregroundStyle(LABEL)]}>
                                        {line.title}
                                    </SwiftText>
                                    <SwiftText modifiers={[PLAN_PROGRESS, lineLimit(1), foregroundStyle(colors.muted)]}>
                                        {line.progress}
                                    </SwiftText>
                                </VStack>
                                <Spacer />
                                <VStack alignment="trailing" spacing={1}>
                                    <SwiftText
                                        modifiers={[AMOUNT, monospacedDigit(), lineLimit(1), foregroundStyle(LABEL)]}
                                    >
                                        {line.amount}
                                    </SwiftText>
                                    <SwiftText
                                        modifiers={[
                                            PLAN_DATE,
                                            lineLimit(1),
                                            foregroundStyle(line.overdue ? colors.expense : colors.muted),
                                        ]}
                                    >
                                        {line.when}
                                    </SwiftText>
                                </VStack>
                            </>
                        )}
                    </HStack>
                );
            })}
        </>
    );
}
