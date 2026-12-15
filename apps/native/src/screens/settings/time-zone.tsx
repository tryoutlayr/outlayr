import Tick02Icon from "@hugeicons-pro/core-stroke-rounded/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { LegendList } from "@legendapp/list/react-native";
import { zoneChoices } from "@outlayr/money/zone-choices";
import { DEVICE_ZONE, namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useCalendars } from "expo-localization";
import { Redirect, Stack, useRouter } from "expo-router";
import { useState, useSyncExternalStore } from "react";
import { Pressable, View } from "react-native";

import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatTime } from "@/domain/dates";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";
import { readSecondClock, subscribeSecondClock } from "@/lib/second-clock";
import { setHomeTimeZoneCommand } from "@/state/time-zone-commands";
import { useAtomAction } from "@/state/use-atom-action";
import { useColors } from "@/theme/use-colors";

const WEEKDAY_KEYS: readonly TranslationKey[] = [
    "dates.weekday.0",
    "dates.weekday.1",
    "dates.weekday.2",
    "dates.weekday.3",
    "dates.weekday.4",
    "dates.weekday.5",
    "dates.weekday.6",
];

type ZoneChoice = ReturnType<typeof zoneChoices>[number];

// The shared now only wakes at the ledger's midnight, so other zones' clocks need their own minute.
const readMinute = () => Math.floor(readSecondClock() / 60_000) * 60_000;

type PickerRow = { key: string; kind: "gap" } | { choice: ZoneChoice; key: string; kind: "zone"; phone: boolean };

function fold(value: string): string {
    return value
        .normalize("NFD")
        .replaceAll(/\p{Diacritic}/gu, "")
        .toLowerCase();
}

function timeLabel(
    choice: ZoneChoice,
    nowMs: number,
    todayKey: string,
    use24Hour: boolean,
    language: Language,
    t: ReturnType<typeof useTranslation>
): string {
    const zone: LedgerZone = namedZone(choice.id) ?? DEVICE_ZONE;
    const calendar = zonedCalendar(zone);
    const time = formatTime(new Date(nowMs), use24Hour, language, zone);
    if (calendar.dayKey(nowMs) === todayKey) {
        return time;
    }
    const weekday = WEEKDAY_KEYS[calendar.parts(nowMs).weekday] ?? "dates.weekday.0";
    return `${t(weekday)} ${time}`;
}

interface ZoneRowProps {
    choice: ZoneChoice;
    nowMs: number;
    onPress: () => void;
    phone: boolean;
    selected: boolean;
    todayKey: string;
    use24Hour: boolean;
    language: Language;
}

function ZoneRow({ choice, nowMs, onPress, phone, selected, todayKey, use24Hour, language }: ZoneRowProps) {
    const colors = useColors();
    const t = useTranslation();
    const label = timeLabel(choice, nowMs, todayKey, use24Hour, language, t);
    const description = phone ? `${choice.city}, ${t("settings.time.thisPhone")}` : choice.city;
    return (
        <Pressable
            accessibilityLabel={`${description}, ${label}`}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            className="border-border flex-row items-center gap-3 border-b py-3 active:opacity-60"
            onPress={onPress}
            testID={`time-zone-${choice.id}`}
        >
            <View className="flex-1 flex-row items-baseline">
                <Text className={cn("text-body text-foreground", (phone || selected) && "font-sans-bold")}>
                    {choice.city}
                </Text>
                {phone ? <Text className="text-body text-muted">{` · ${t("settings.time.thisPhone")}`}</Text> : null}
            </View>
            <View className="flex-row items-center gap-1.5">
                <Text className="text-body text-muted tabular-nums" numberOfLines={1}>
                    {label}
                </Text>
                <View className="w-5 items-center">
                    {selected ? (
                        <HugeiconsIcon color={colors.tint} icon={Tick02Icon} size={20} strokeWidth={2.4} />
                    ) : null}
                </View>
            </View>
        </Pressable>
    );
}

export function TimeZonePicker() {
    // Members read the owner's zone in Settings; a deep link here must not let them move it.
    return activeLedgerIsJoined() ? <Redirect href="/settings/time" /> : <TimeZoneList />;
}

function TimeZoneList() {
    const db = useDatabase();
    const router = useRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const nowMs = useSyncExternalStore(subscribeSecondClock, readMinute);
    const phoneZone = useCalendars()[0]?.timeZone ?? null;
    const home = useLedgerZone(db).timeZone;
    const selected = home ?? phoneZone;
    const [query, setQuery] = useState("");
    const setHome = useAtomAction(setHomeTimeZoneCommand, {
        onSuccess: () => router.back(),
    });
    const choices = zoneChoices(nowMs, [home, phoneZone]);
    const phoneChoice = phoneZone === null ? null : (choices.find((choice) => choice.id === phoneZone) ?? null);
    const normalizedQuery = fold(query.trim());
    const matches = (choice: ZoneChoice) =>
        normalizedQuery === "" ||
        fold(choice.city).includes(normalizedQuery) ||
        fold(choice.id).includes(normalizedQuery) ||
        fold(choice.id.replaceAll("_", " ")).includes(normalizedQuery);
    const phoneMatches = phoneChoice !== null && matches(phoneChoice);
    const options = choices.filter((choice) => choice.id !== phoneZone && matches(choice));
    const rows: PickerRow[] = [];
    if (phoneMatches && phoneChoice !== null) {
        rows.push({ choice: phoneChoice, key: `phone:${phoneChoice.id}`, kind: "zone", phone: true });
        if (options.length > 0) {
            rows.push({ key: "gap", kind: "gap" });
        }
    }
    for (const choice of options) {
        rows.push({ choice, key: `zone:${choice.id}`, kind: "zone", phone: false });
    }
    const todayKey = zonedCalendar(DEVICE_ZONE).dayKey(nowMs);

    return (
        <View className="bg-background flex-1">
            <Stack.SearchBar
                autoCapitalize="none"
                hideWhenScrolling={false}
                onChangeText={(event) => setQuery(event.nativeEvent.text)}
                // Android only: collapsing the field back into its icon drops the filter with it.
                onClose={() => setQuery("")}
                placeholder={t("settings.time.zoneSearch")}
            />
            <LegendList
                contentContainerStyle={{ paddingBottom: 40, paddingHorizontal: 20 }}
                contentInsetAdjustmentBehavior="automatic"
                data={rows}
                extraData={`${selected ?? ""}|${nowMs}|${use24Hour}|${language}|${todayKey}`}
                getItemType={(row: PickerRow) => row.kind}
                keyboardDismissMode="on-drag"
                keyboardShouldPersistTaps="handled"
                keyExtractor={(row: PickerRow) => row.key}
                renderItem={({ item }: { item: PickerRow }) =>
                    item.kind === "gap" ? (
                        <View className="h-3" />
                    ) : (
                        <ZoneRow
                            choice={item.choice}
                            language={language}
                            nowMs={nowMs}
                            onPress={() => {
                                setHome({ db, zone: item.choice.id });
                            }}
                            phone={item.phone}
                            selected={item.choice.id === selected}
                            todayKey={todayKey}
                            use24Hour={use24Hour}
                        />
                    )
                }
            />
        </View>
    );
}
