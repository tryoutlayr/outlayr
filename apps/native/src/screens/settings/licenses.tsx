import { LegendList } from "@legendapp/list/react-native";
import { Stack } from "expo-router";
import { View } from "react-native";

import { LinkRow } from "@/components/list/list-row";
import { ScreenHeader } from "@/components/screen-header";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { Text } from "@/components/text";
import { usePageRouter } from "@/navigation/page-router";
import { CARDS_WIDTH, useReadableGutter } from "@/navigation/screen-frame";

import licenses from "./licenses.json";

const PER_CARD = 15;
/** "Apache-2.0", the longest that still leaves the package its name. */
const LONGEST_BESIDE = 10;

type License = (typeof licenses)[number];

/** A card of every license would mount all of them at once, so the list recycles cards of a few. */
const CARDS: License[][] = Array.from({ length: Math.ceil(licenses.length / PER_CARD) }, (_, index) =>
    licenses.slice(index * PER_CARD, (index + 1) * PER_CARD)
);

export function Licenses() {
    const router = usePageRouter();
    const paddingHorizontal = useReadableGutter(16, CARDS_WIDTH);
    return (
        <LegendList
            className="ios:bg-background android:bg-m3-surface"
            contentContainerStyle={{ paddingBottom: 40, paddingHorizontal, paddingTop: 12 }}
            contentInsetAdjustmentBehavior="automatic"
            data={CARDS}
            keyExtractor={(card) => card[0]?.name ?? ""}
            renderItem={({ item: card }) => (
                <SettingsCard>
                    {card.map(({ license, name }) => {
                        const beside = license.length <= LONGEST_BESIDE;
                        return (
                            <LinkRow
                                detail={beside ? undefined : license}
                                key={name}
                                onPress={() => router.push({ params: { name }, pathname: "/settings/licenses/[name]" })}
                                title={name}
                                value={beside ? license : undefined}
                            />
                        );
                    })}
                </SettingsCard>
            )}
        />
    );
}

export function LicenseDetail({ name }: { name: string }) {
    const license = licenses.find((entry) => entry.name === name);
    return (
        <SettingsScreen>
            <ScreenHeader title={name} />
            <Stack.Screen.BackButton displayMode="minimal" />
            {license ? (
                <View className="gap-3 pt-3">
                    <Text className="text-caption font-sans-bold text-muted">
                        {`${license.version} · ${license.license}`}
                    </Text>
                    <Text className="text-caption text-foreground" selectable>
                        {license.text}
                    </Text>
                </View>
            ) : null}
        </SettingsScreen>
    );
}
