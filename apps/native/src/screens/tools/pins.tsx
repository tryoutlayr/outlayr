import Edit02Icon from "@hugeicons-pro/core-stroke-rounded/Edit02Icon";
import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { useState } from "react";
import { Platform, Pressable, StyleSheet, View } from "react-native";

import { Text } from "@/components/text";
import { useDatabase } from "@/contexts/local-data-context";
import { PIN_LIMIT } from "@/domain/explore";
import type { ToolId } from "@/domain/explore";
import { useTranslation } from "@/i18n/context";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";

import { setPins, usePins } from "./preferences";
import { ToolIcon } from "./tool-icon";
import { useExploreSections } from "./tools";
import type { Tool } from "./tools";

const android = Platform.OS === "android";

function toolsById(tools: Tool[], ids: readonly ToolId[]) {
    return ids.map((id) => tools.find((tool) => tool.id === id)).filter((tool) => tool !== undefined);
}

export function Pins() {
    const t = useTranslation();
    const db = useDatabase();
    const colors = useColors();
    const m3 = useMaterialColors();
    const sections = useExploreSections("");
    const tools = sections.flatMap((section) => section.tools);
    const saved = usePins();
    const pins = toolsById(tools, saved);
    const unavailable = saved.filter((id) => !pins.some((tool) => tool.id === id));
    const names: Partial<Record<ToolId, string>> = {
        banks: t("explore.banks"),
        messages: t(android ? "settings.wallet.messages" : "settings.wallet.bankSection"),
        webhooks: t("nav.settings.webhooks"),
    };
    const [draft, edit] = useState<ToolId[] | null>(null);
    const save = useAtomAction(setPins, { onSuccess: () => edit(null) });
    const accent = android ? m3.primary : colors.tint;
    const hairline = android ? m3.outlineVariant : colors.separator;
    const options: { id: ToolId; title: string; tool?: Tool }[] = [
        ...tools.map((tool) => ({ id: tool.id, title: tool.title, tool })),
        ...unavailable.map((id) => ({
            id,
            title: `${names[id] ?? id} (${t("explore.unavailable")})`,
        })),
    ];
    return (
        <View style={styles.group}>
            <View style={styles.header}>
                <Text
                    accessibilityRole="header"
                    className={android ? "font-sans-medium text-m3-on-surface" : "font-sans-bold text-foreground"}
                    style={styles.heading}
                >
                    {t("explore.pinned")}
                </Text>
                <Pressable
                    accessibilityRole="button"
                    testID="explore-edit"
                    hitSlop={8}
                    style={styles.edit}
                    onPress={() => (draft ? save({ db, pins: draft }) : edit([...saved]))}
                >
                    {android && !draft ? <HugeiconsIcon icon={Edit02Icon} color={accent} size={16} /> : null}
                    <Text className="font-sans-medium" style={{ color: accent, fontSize: android ? 14 : 17 }}>
                        {t(draft ? "common.done" : "common.edit")}
                    </Text>
                </Pressable>
            </View>
            <View style={[styles.hairline, { backgroundColor: hairline }]} />
            {draft ? (
                <View style={[styles.editor, { backgroundColor: android ? m3.surfaceContainerHigh : colors.surface }]}>
                    <Text
                        className={android ? "text-m3-on-surface-variant font-sans" : "text-muted font-sans"}
                        style={styles.editorNote}
                    >
                        {t("explore.pinsLimit")}
                    </Text>
                    {options.map((option) => {
                        const selected = draft.includes(option.id);
                        const disabled = !selected && draft.length >= PIN_LIMIT;
                        return (
                            <Pressable
                                key={option.id}
                                testID={`explore-toggle-${option.id}`}
                                accessibilityRole="checkbox"
                                accessibilityState={{ checked: selected, disabled }}
                                disabled={disabled}
                                onPress={() =>
                                    edit(selected ? draft.filter((id) => id !== option.id) : [...draft, option.id])
                                }
                                style={[styles.choice, disabled && styles.faded]}
                            >
                                {option.tool ? <ToolIcon size={20} tool={option.tool} /> : null}
                                <Text
                                    className={android ? "text-m3-on-surface font-sans" : "text-foreground font-sans"}
                                    style={styles.choiceLabel}
                                >
                                    {option.title}
                                </Text>
                                {selected ? <HugeiconsIcon icon={Tick02Icon} size={22} color={accent} /> : null}
                            </Pressable>
                        );
                    })}
                </View>
            ) : null}
            {!draft && pins.length > 0 ? (
                <View style={styles.pinGrid}>
                    {pins.map((tool, index) => (
                        <Pressable
                            key={tool.id}
                            accessibilityRole="button"
                            accessibilityLabel={tool.title}
                            testID={`explore-pin-${tool.id}`}
                            onPress={() => tool.open("pin")}
                            style={({ pressed }) => [styles.pin, pressed && styles.faded]}
                        >
                            {index > 0 ? <View style={[styles.divider, { backgroundColor: hairline }]} /> : null}
                            <ToolIcon size={20} tool={tool} />
                            <Text
                                className={
                                    android ? "font-sans-medium text-m3-on-surface" : "text-foreground font-sans"
                                }
                                style={styles.pinLabel}
                            >
                                {tool.title}
                            </Text>
                        </Pressable>
                    ))}
                </View>
            ) : null}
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
    hairline: { height: StyleSheet.hairlineWidth, marginBottom: 12 },
    edit: { flexDirection: "row", maxWidth: "100%", alignItems: "center", gap: 6, minHeight: 30 },
    editor: { borderRadius: 22, padding: 14 },
    editorNote: { marginBottom: 10 },
    choice: {
        flexDirection: "row",
        alignItems: "center",
        justifyContent: "flex-start",
        minHeight: 54,
        gap: 12,
        paddingVertical: 5,
    },
    choiceLabel: { flex: 1, textAlign: "left", fontSize: 17 },
    faded: { opacity: 0.5 },
    pinGrid: { flexDirection: "row", alignItems: "stretch" },
    pin: { flex: 1, alignItems: "center", gap: 6, paddingHorizontal: 2, paddingVertical: 8 },
    pinLabel: { fontSize: android ? 15 : 17, lineHeight: 22, textAlign: "center", letterSpacing: -0.35 },
    divider: { position: "absolute", width: StyleSheet.hairlineWidth, top: 10, bottom: 10, left: 0 },
});
