import Cancel01Icon from "@hugeicons-pro/core-stroke-rounded/Cancel01Icon";
import Search01Icon from "@hugeicons-pro/core-stroke-rounded/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useRouter } from "expo-router";
import { useState } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { LinkRow, SettingsSection } from "@/components/list/list-row";
import { Text, TextInput } from "@/components/text";
import { useDisplaySettings, useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useGlobalCurrency } from "@/data/app-meta";
import { useCurrentMainBudget } from "@/data/budgets";
import { useDebtsOverview } from "@/data/debts";
import { useLedgerZone } from "@/data/ledger-zone";
import { usePaymentDues } from "@/data/payment-dues";
import { useSubscriptions } from "@/data/use-insights-answers";
import { useNow } from "@/data/use-now";
import { formatSentenceDate } from "@/domain/dates";
import type { ToolId } from "@/domain/explore";
import { formatAmount, maskedAmount } from "@/domain/money";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import { useLanguage, useTranslation } from "@/i18n/context";
import { trackExploreItem } from "@/navigation/analytics";
import { useReadableGutter, useScreenSize } from "@/navigation/screen-frame";
import { useBarInset } from "@/navigation/tab-bar";
import { matchingSettings } from "@/screens/settings/search-index";
import { withAlpha } from "@/theme/shade";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { Suggestions } from "./highlights";
import { ToolIcon } from "./tool-icon";
import { useExploreSections } from "./tools";
import type { Tool } from "./tools";

type Columns = 1 | 2;
const IS_ANDROID = Platform.OS === "android";

function useColumns(gutter: number): Columns {
    const { width } = useScreenSize();
    const { fontScale } = useWindowDimensions();
    const accessible = useAccessibilityTextSize();
    const room = (width - gutter * 2) / fontScale;
    if (accessible || room < 240) {
        return 1;
    }
    return 2;
}

function ToolCell({
    android,
    columns,
    detail,
    tool,
}: {
    android: boolean;
    columns: Columns;
    detail?: string;
    tool: Tool;
}) {
    return (
        <View style={[styles.cell, { width: columns === 1 ? "100%" : "50%" }]}>
            <Pressable
                accessibilityLabel={detail ? `${tool.title}. ${detail}` : tool.title}
                accessibilityRole="button"
                onPress={() => tool.open()}
                testID={`tool-${tool.id}`}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}
            >
                <ToolIcon size={20} tool={tool} />
                <View style={styles.rowText}>
                    <Text
                        className={android ? "text-m3-on-surface font-sans" : "text-foreground font-sans"}
                        style={styles.rowTitle}
                        numberOfLines={2}
                    >
                        {tool.title}
                    </Text>
                    {detail ? (
                        <Text
                            className={android ? "text-m3-on-surface-variant font-sans" : "text-muted font-sans"}
                            style={styles.detail}
                            numberOfLines={2}
                        >
                            {detail}
                        </Text>
                    ) : null}
                </View>
            </Pressable>
        </View>
    );
}

function ToolSection({
    android,
    columns,
    details,
    section,
}: {
    android: boolean;
    columns: Columns;
    details: Partial<Record<ToolId, string>>;
    section: { title: string; tools: Tool[] };
}) {
    const colors = useColors();
    const m3 = useMaterialColors();
    const hairline = android ? m3.outlineVariant : colors.separator;
    return (
        <View style={{ marginTop: android ? 22 : 19 }}>
            <Text
                accessibilityRole="header"
                className={android ? "font-sans-medium text-m3-on-surface" : "font-sans-bold text-foreground"}
                style={android ? styles.headingAndroid : styles.headingIos}
            >
                {section.title}
            </Text>
            <View style={[styles.hairline, { backgroundColor: hairline }]} />
            <View style={styles.grid}>
                {section.tools.map((tool) => (
                    <ToolCell android={android} columns={columns} detail={details[tool.id]} key={tool.id} tool={tool} />
                ))}
            </View>
        </View>
    );
}

function ToolsHeader({
    android,
    onChangeText,
    query,
}: {
    android: boolean;
    onChangeText: (text: string) => void;
    query: string;
}) {
    const t = useTranslation();
    const colors = useColors();
    const m3 = useMaterialColors();

    return (
        <View
            style={[
                styles.search,
                {
                    backgroundColor: android ? m3.surfaceContainerHigh : withAlpha(colors.foreground, 0.075),
                    borderRadius: android ? 30 : 23,
                    gap: android ? 14 : 7,
                    minHeight: android ? 56 : 42,
                    paddingHorizontal: android ? 18 : 13,
                },
            ]}
        >
            <HugeiconsIcon color={android ? m3.onSurface : colors.muted} icon={Search01Icon} size={android ? 22 : 19} />
            <TextInput
                accessibilityLabel={t("nav.search")}
                testID="explore-search"
                autoCapitalize="none"
                autoCorrect={false}
                onChangeText={onChangeText}
                placeholder={t("explore.search")}
                placeholderTextColor={android ? m3.onSurfaceVariant : colors.muted}
                returnKeyType="search"
                style={[
                    styles.input,
                    { color: android ? m3.onSurface : colors.foreground, fontSize: android ? 16 : 17 },
                ]}
                value={query}
            />
            {query.length > 0 ? (
                <Pressable
                    accessibilityLabel={t("common.clearSearch")}
                    accessibilityRole="button"
                    hitSlop={6}
                    onPress={() => onChangeText("")}
                    style={styles.clear}
                >
                    <HugeiconsIcon color={android ? m3.onSurface : colors.foreground} icon={Cancel01Icon} size={20} />
                </Pressable>
            ) : null}
        </View>
    );
}

export function Tools() {
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const db = useDatabase();
    const nowMs = useNow();
    const zone = useLedgerZone(db);
    const insets = useSafeAreaInsets();
    const android = Platform.OS === "android";
    const gutter = useReadableGutter(android ? 16 : 17);
    const barInset = useBarInset();
    const columns = useColumns(gutter);
    const [query, setQuery] = useState("");
    const sections = useExploreSections(query);
    const featured = query.trim() === "";
    const settings = t("settings.screenTitle");
    const results = matchingSettings(t, query).filter(
        (entry) => !sections.some((section) => section.tools.some((item) => item.title === t(entry.title)))
    );
    const currency = useGlobalCurrency(db);
    const hidden = useSetting("hideAmounts");
    const { showCents } = useDisplaySettings().state;
    const debts = useDebtsOverview(db, nowMs);
    const mainBudget = useCurrentMainBudget(db, nowMs);
    const dues = usePaymentDues(db, nowMs);
    const subscriptions = useSubscriptions(db, nowMs, true, zone);

    const money = (amount: number, code: string) =>
        hidden ? maskedAmount(code) : formatAmount(amount, code, showCents, language);
    const details: Partial<Record<ToolId, string>> = {};
    const hasAssets = debts.overview?.rows.some((row) => row.kind === "asset") ?? false;
    if (hasAssets) {
        details.accounts = t("accounts.net.yours", { amount: money(debts.inAccounts, currency) });
    }
    if (mainBudget) {
        const amount = money(Math.abs(mainBudget.leftover), currency);
        details.budgets = `${amount} ${t(mainBudget.overBudget ? "budgets.suffix.over" : "budgets.suffix.left")}`;
    }
    const nextDebt = dues.find((due) => due.kind !== "cuota");
    if (nextDebt) {
        details.debts = t("accounts.card.due", {
            amount: money(nextDebt.amount, nextDebt.currency),
            date: formatSentenceDate(nextDebt.dueOn, language, zone),
        });
    }
    const nextCuota = dues.find((due) => due.kind === "cuota");
    if (nextCuota) {
        details.installments = `${nextCuota.name} · ${nextCuota.index}/${nextCuota.count}`;
    }
    if (subscriptions) {
        details.subscriptions = t("insights.widget.perMonth", {
            amount: money(subscriptions.perMonth, currency),
        });
    }
    const tools = sections.flatMap((section) => section.tools);
    const directory = (suggested: readonly ToolId[]) => (
        <>
            {sections.map((section) => {
                const visible =
                    suggested.length === 0
                        ? section.tools
                        : section.tools.filter((tool) => !suggested.includes(tool.id));
                if (visible.length === 0) {
                    return null;
                }
                return (
                    <ToolSection
                        android={android}
                        columns={columns}
                        details={details}
                        key={section.title}
                        section={visible.length === section.tools.length ? section : { ...section, tools: visible }}
                    />
                );
            })}
        </>
    );

    return (
        <ScrollView
            automaticallyAdjustKeyboardInsets
            className={android ? "bg-m3-surface flex-1" : "bg-background flex-1"}
            contentContainerStyle={{
                paddingBottom: android ? insets.bottom + 32 : 84,
                paddingHorizontal: gutter,
                paddingTop: 0,
            }}
            contentInset={barInset}
            contentInsetAdjustmentBehavior="automatic"
            keyboardDismissMode="on-drag"
            keyboardShouldPersistTaps="handled"
        >
            <ToolsHeader android={android} onChangeText={setQuery} query={query} />
            {sections.length === 0 && results.length === 0 ? (
                <Text
                    accessibilityLiveRegion="polite"
                    className={
                        android
                            ? "text-body text-m3-on-surface py-8 text-center"
                            : "text-body text-foreground py-8 text-center"
                    }
                >
                    {t("settings.search.empty", { query: query.trim() })}
                </Text>
            ) : null}
            {featured ? <Suggestions columns={columns} renderDirectory={directory} tools={tools} /> : directory([])}
            {results.length > 0 ? (
                <SettingsSection title={settings}>
                    {results.map(({ id, icon, title, target, trail }) => (
                        <LinkRow
                            detail={trail?.map((key) => t(key)).join(" › ")}
                            icon={icon}
                            key={id}
                            onPress={() => {
                                trackExploreItem("settings", "search");
                                router.push(
                                    target === "row" ? { pathname: "/settings", params: { focus: id } } : target.page
                                );
                            }}
                            title={t(title)}
                        />
                    ))}
                </SettingsSection>
            ) : null}
        </ScrollView>
    );
}

const styles = StyleSheet.create({
    cell: { paddingRight: 6 },
    clear: { alignItems: "center", height: 32, justifyContent: "center", width: 32 },
    detail: { fontSize: IS_ANDROID ? 13 : 14, lineHeight: IS_ANDROID ? 17 : 18, letterSpacing: -0.2 },
    grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 4 },
    hairline: { height: StyleSheet.hairlineWidth, marginBottom: 10 },
    headingAndroid: { fontSize: 20, letterSpacing: -0.35, lineHeight: 26, marginBottom: 8 },
    headingIos: { fontSize: 20, letterSpacing: -0.6, lineHeight: 26, marginBottom: 8 },
    input: { flex: 1, paddingHorizontal: 0, paddingVertical: 8 },
    pressed: { opacity: 0.55 },
    row: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 6 },
    rowText: { flex: 1, gap: 2 },
    rowTitle: {
        fontSize: IS_ANDROID ? 16 : 17,
        lineHeight: IS_ANDROID ? 21 : 22,
        letterSpacing: IS_ANDROID ? -0.2 : -0.41,
    },
    search: { alignItems: "center", flexDirection: "row" },
});
