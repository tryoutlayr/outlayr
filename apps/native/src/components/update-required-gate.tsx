import { useAtomValue } from "@effect/atom-react/Hooks";
import { Button } from "panelui-native/components/button";
import type { ReactNode } from "react";
import { ScrollView, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { MonoLabel } from "@/components/mono-label";
import { OutlayrMark } from "@/components/outlayr-mark";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { requiredVersionAtom } from "@/lib/minimum-version";
import { SILENT } from "@/state/atom-command";
import { appAtomRegistry } from "@/state/atom-registry";
import { openStoreListingCommand } from "@/state/link-commands";
import { fireAtomCommand } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

export function UpdateRequiredGate({ children }: { readonly children: ReactNode }) {
    const required = useAtomValue(requiredVersionAtom);
    if (required === null) {
        return children;
    }
    return (
        <UpdateRequiredView
            current={required.current}
            minimum={required.minimum}
            onOpen={() => {
                fireAtomCommand(appAtomRegistry, openStoreListingCommand, undefined, {}, SILENT);
            }}
        />
    );
}

export function UpdateRequiredView({
    current,
    minimum,
    onOpen,
}: {
    readonly current: string;
    readonly minimum: string;
    readonly onOpen: () => void;
}) {
    const t = useTranslation();
    const colors = useColors();
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    return (
        <View className="bg-background flex-1" style={{ paddingTop: insets.top }}>
            <ScrollView
                className="flex-1"
                contentContainerClassName="px-6 pb-6"
                contentContainerStyle={{ paddingTop: (height - insets.top - insets.bottom) / 3 }}
            >
                <OutlayrMark color={colors.foreground} size={40} />
                <Text accessibilityRole="header" className="font-sans-semibold text-foreground text-title pt-4">
                    {t("update.required.title")}
                </Text>
                <Text className="text-muted text-body pt-2">{t("update.required.body")}</Text>
                <MonoLabel className="pt-4">{t("update.required.version", { current, minimum })}</MonoLabel>
            </ScrollView>
            <View className="px-4" style={{ paddingBottom: Math.max(insets.bottom, 16) }}>
                <Button className="rounded-full" fullWidth onPress={onOpen} size="md" variant="primary">
                    {t("update.required.open")}
                </Button>
            </View>
        </View>
    );
}
