import { Platform, StyleSheet } from "react-native";

const android = Platform.OS === "android";

export const TOOL_STYLES = StyleSheet.create({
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
    edit: { flexDirection: "row", maxWidth: "100%", alignItems: "center", gap: 6, minHeight: 30 },
});
