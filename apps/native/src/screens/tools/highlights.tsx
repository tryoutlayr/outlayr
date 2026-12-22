import MoreHorizontalIcon from "@hugeicons-pro/core-stroke-rounded/MoreHorizontalIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Alert, Platform, Pressable, StyleSheet, View } from "react-native";

import { TapMenu } from "@/components/tap-menu";
import { Text } from "@/components/text";
import { useSetting } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useMeta } from "@/data/app-meta";
import type { Signals, ToolId } from "@/domain/explore";
import { useTranslation } from "@/i18n/context";
import type { TranslateFn } from "@/i18n/context";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { personalize, dismissSuggestion, usePins } from "./preferences";
import { ToolIcon } from "./tool-icon";
import type { Tool } from "./tools";
import { useSuggestions } from "./use-suggestions";

const android = Platform.OS === "android";

interface Props {
    columns: 1 | 2;
    tools: Tool[];
}

function toolsById(tools: Tool[], ids: readonly ToolId[]) {
    return ids.map((id) => tools.find((tool) => tool.id === id)).filter((tool) => tool !== undefined);
}

function details(id: ToolId, signals: Signals | undefined, hidden: boolean, t: TranslateFn) {
    switch (id) {
        case "year": {
            return t(signals && signals.months >= 6 ? "explore.yearHistory" : "explore.yearHint");
        }
        case "wallet": {
            return t("explore.walletHint");
        }
        case "goals": {
            return hidden || signals?.progress == null
                ? t("explore.goalsHint")
                : t("explore.progress", { percent: signals.progress });
        }
        case "subscriptions": {
            return !signals || signals.subscriptions === 1
                ? t("explore.subOne")
                : t("explore.subs", { count: signals.subscriptions });
        }
        case "installments": {
            if (!signals || signals.overdue) {
                return t("explore.overdue");
            }
            return signals.due === 1 ? t("explore.dueOne") : t("explore.due", { count: signals.due });
        }
        default: {
            return t("explore.budgetsHint");
        }
    }
}

export function Suggestions({ tools, columns }: Props) {
    const db = useDatabase();
    const visits = useMeta(db, "exploreVisits");
    const update = useAtomAction(personalize);
    const t = useTranslation();
    const colors = useColors();
    const m3 = useMaterialColors();
    const enabled = visits !== null;
    const label = t(enabled ? "explore.turnOff" : "explore.personalize");
    const confirm = () =>
        Alert.alert(t("explore.forYou"), t(enabled ? "explore.offDetail" : "explore.optIn"), [
            { text: t("common.cancel"), style: "cancel" },
            { text: label, onPress: () => update({ db, enabled: !enabled }) },
        ]);
    return (
        <View style={styles.group}>
            <View style={styles.header}>
                <Text
                    accessibilityRole="header"
                    className={android ? "font-sans-medium text-m3-on-surface" : "font-sans-bold text-foreground"}
                    style={styles.heading}
                >
                    {t("explore.forYou")}
                </Text>
                <Pressable
                    testID="explore-personalize"
                    accessibilityRole="button"
                    accessibilityLabel={enabled ? t("explore.turnOff") : label}
                    accessibilityState={{ selected: enabled }}
                    hitSlop={8}
                    style={styles.edit}
                    onPress={confirm}
                >
                    <Text
                        className="font-sans-medium"
                        style={{
                            color: android ? m3.primary : colors.tint,
                            fontSize: android ? 14 : 17,
                            flexShrink: 1,
                        }}
                    >
                        {enabled ? t("explore.personalized") : label}
                    </Text>
                </Pressable>
            </View>
            <View style={[styles.hairline, { backgroundColor: android ? m3.outlineVariant : colors.separator }]} />
            {visits === null ? (
                <StarterCards columns={columns} tools={tools} />
            ) : (
                <PersonalCards columns={columns} tools={tools} visits={visits} />
            )}
        </View>
    );
}

function PersonalCards({ visits, ...props }: Props & { visits: Readonly<Record<string, number>> }) {
    const { ids, signals } = useSuggestions(visits);
    return <Cards {...props} ids={ids} signals={signals} />;
}

function StarterCards(props: Props) {
    const dismissed = useMeta(useDatabase(), "exploreDismissed");
    const pins = usePins();
    const defaults: ToolId[] = ["budgets", "wallet", "goals", "year"];
    const ids = defaults.filter((id) => !pins.includes(id) && !dismissed.includes(id)).slice(0, 2);
    return <Cards {...props} ids={ids} />;
}

function Cards({ tools, columns, ids, signals }: Props & { ids: readonly ToolId[]; signals?: Signals }) {
    const db = useDatabase();
    const dismiss = useAtomAction(dismissSuggestion);
    const hidden = useSetting("hideAmounts");
    const colors = useColors();
    const m3 = useMaterialColors();
    const t = useTranslation();
    const cards = toolsById(tools, ids);
    if (cards.length === 0) {
        return null;
    }
    return (
        <View style={styles.grid}>
            {cards.map((tool) => {
                const { id } = tool;
                const title = id === "wallet" ? t("explore.wallet") : tool.title;
                const reason = details(id, signals, hidden, t);
                return (
                    <View key={id} style={[styles.cell, { width: columns === 1 ? "100%" : "50%" }]}>
                        <View style={styles.suggestionRow}>
                            <Pressable
                                accessibilityRole="button"
                                accessibilityLabel={`${title}. ${reason}`}
                                testID={`explore-suggestion-${id}`}
                                onPress={() => tool.open("for_you")}
                                style={({ pressed }) => [styles.body, pressed && styles.faded]}
                            >
                                <ToolIcon size={20} tool={tool} />
                                <View style={styles.text}>
                                    <Text
                                        className={
                                            android
                                                ? "font-sans-medium text-m3-on-surface"
                                                : "text-foreground font-sans-semibold"
                                        }
                                        style={styles.title}
                                        numberOfLines={2}
                                    >
                                        {title}
                                    </Text>
                                    <Text
                                        className={
                                            android ? "text-m3-on-surface-variant font-sans" : "text-muted font-sans"
                                        }
                                        style={styles.reason}
                                        numberOfLines={columns === 1 ? undefined : 3}
                                    >
                                        {reason}
                                    </Text>
                                </View>
                            </Pressable>
                            <TapMenu
                                accessibilityLabel={`${title}, ${t("explore.dismiss")}`}
                                items={[
                                    { id: "hide", label: t("explore.dismiss"), onPress: () => dismiss({ db, id }) },
                                ]}
                            >
                                <View style={styles.menuIcon}>
                                    <HugeiconsIcon
                                        size={18}
                                        icon={MoreHorizontalIcon}
                                        color={android ? m3.onSurfaceVariant : colors.muted}
                                    />
                                </View>
                            </TapMenu>
                        </View>
                    </View>
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    group: { marginTop: android ? 22 : 19 },
    heading: {
        fontSize: 20,
        letterSpacing: android ? -0.35 : -0.6,
        lineHeight: 26,
        flexShrink: 1,
    },
    header: {
        flexDirection: "row",
        flexWrap: "wrap",
        alignItems: "center",
        justifyContent: "space-between",
        marginBottom: 8,
    },
    hairline: { height: StyleSheet.hairlineWidth, marginBottom: 8 },
    edit: { flexDirection: "row", maxWidth: "100%", alignItems: "center", gap: 6, minHeight: 30 },
    grid: { flexDirection: "row", flexWrap: "wrap", rowGap: 6 },
    cell: { paddingRight: 6 },
    suggestionRow: { flexDirection: "row", alignItems: "flex-start" },
    body: { flex: 1, flexDirection: "row", alignItems: "flex-start", gap: 12, paddingVertical: 6 },
    text: { flex: 1, gap: 2 },
    title: { fontSize: android ? 16 : 17, lineHeight: android ? 21 : 22, letterSpacing: android ? -0.2 : -0.41 },
    reason: { fontSize: android ? 13 : 14, lineHeight: android ? 17 : 18, letterSpacing: -0.2 },
    faded: { opacity: 0.5 },
    menuIcon: { height: 36, width: 32, alignItems: "center", justifyContent: "center" },
});
