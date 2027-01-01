import { HugeiconsIcon } from "@hugeicons/react-native";
import { zoneChoices } from "@outlayr/money/zone-choices";
import { DEVICE_ZONE, namedZone, zonedCalendar } from "@outlayr/money/zoned-calendar";
import type { LedgerZone } from "@outlayr/money/zoned-calendar";
import { useCalendars } from "expo-localization";
import { Redirect } from "expo-router";
import { useDeferredValue, useRef, useState, useSyncExternalStore } from "react";
import { View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { ChoiceRow } from "@/components/list/list-row";
import { useArea } from "@/components/settings/area-context";
import { AreaPage } from "@/components/settings/area-page";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { solidIcon } from "@/components/settings/settings-solid-icons";
import { Text } from "@/components/text";
import { useDisplaySettings } from "@/contexts/display-settings-context";
import { useDatabase } from "@/contexts/local-data-context";
import { useLedgerZone } from "@/data/ledger-zone";
import { formatTime } from "@/domain/dates";
import { LARGEST_TITLE_FONT_SCALE, useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";
import type { TranslationKey } from "@/i18n/catalog";
import { useLanguage, useTranslation } from "@/i18n/context";
import type { Language } from "@/i18n/languages";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";
import { readSecondClock, subscribeSecondClock } from "@/lib/second-clock";
import { usePageRouter } from "@/navigation/page-router";
import { setHomeTimeZoneCommand } from "@/state/time-zone-commands";
import { useAtomAction } from "@/state/use-atom-action";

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

/** Enough to fill the page while the rest of the list renders behind it. */
const FIRST_ROWS = 14;
const GLOBE = 76;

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

function ZoneClock({ city, time }: { city: string; time: string }) {
    const { ink } = useArea();
    const largeText = useAccessibilityTextSize();
    return (
        <View className="flex-row items-center gap-3">
            <View accessible className="flex-1">
                <Text
                    adjustsFontSizeToFit
                    className="font-sans-bold text-[38px] leading-[42px] tracking-tight tabular-nums"
                    maxFontSizeMultiplier={LARGEST_TITLE_FONT_SCALE}
                    numberOfLines={1}
                    style={{ color: ink }}
                >
                    {time}
                </Text>
                <Text className="text-caption font-sans-semibold" style={{ color: ink }}>
                    {city}
                </Text>
            </View>
            {largeText ? null : (
                <View
                    accessibilityElementsHidden
                    importantForAccessibility="no-hide-descendants"
                    style={{ opacity: 0.18 }}
                >
                    <HugeiconsIcon color={ink} icon={solidIcon("Globe").glyph} size={GLOBE} />
                </View>
            )}
        </View>
    );
}

export function TimeZonePicker() {
    // Members read the owner's zone in Settings; a deep link here must not let them move it.
    return activeLedgerIsJoined() ? <Redirect href="/settings/time" /> : <TimeZoneList />;
}

function TimeZoneList() {
    const db = useDatabase();
    const router = usePageRouter();
    const t = useTranslation();
    const { language } = useLanguage();
    const { use24Hour } = useDisplaySettings().state;
    const largeText = useAccessibilityTextSize();
    const nowMs = useSyncExternalStore(subscribeSecondClock, readMinute);
    const phoneZone = useCalendars()[0]?.timeZone ?? null;
    const home = useLedgerZone(db).timeZone;
    const selected = home ?? phoneZone;
    // The rows keep the order they opened in: a pick must not jump to the top while the page closes.
    const [first] = useState(selected);
    const searchBar = useRef<SearchBarCommands>(null);
    const [query, setQuery] = useState("");
    const setHome = useAtomAction(setHomeTimeZoneCommand, {
        onSuccess: () => router.back(),
    });
    const choices = zoneChoices(nowMs, [home, phoneZone]);
    const current = choices.find(({ id }) => id === selected) ?? choices.find(({ id }) => id === "UTC");
    const wanted = fold(query.trim());
    const matches = choices
        .filter(({ city, id }) => [city, id, id.replaceAll("_", " ")].some((name) => fold(name).includes(wanted)))
        .sort(
            (a, b) =>
                Number(b.id === first) - Number(a.id === first) ||
                Number(b.id === phoneZone) - Number(a.id === phoneZone) ||
                a.city.localeCompare(b.city, language)
        );
    const shown = useDeferredValue(matches.length, FIRST_ROWS);
    const todayKey = zonedCalendar(DEVICE_ZONE).dayKey(nowMs);
    const clockOf = (choice: ZoneChoice) => timeLabel(choice, nowMs, todayKey, use24Hour, language, t);

    return (
        <>
            <SettingsSearchBar
                onChangeText={setQuery}
                onClear={() => setQuery("")}
                placeholder={t("settings.time.zoneSearch")}
                ref={searchBar}
            />
            <AreaPage
                area="ledger"
                header={current ? <ZoneClock city={current.city} time={clockOf(current)} /> : null}
                keyboardShouldPersistTaps="handled"
                title={t("settings.time.zoneSection")}
            >
                {matches.length === 0 ? (
                    <Text className="text-subtitle text-muted px-1 pt-1">
                        {t("settings.search.empty", { query: query.trim() })}
                    </Text>
                ) : (
                    <SettingsCard>
                        {matches.slice(0, shown).map((choice) => (
                            <View collapsable={false} key={choice.id} testID={`time-zone-${choice.id}`}>
                                <ChoiceRow
                                    detail={largeText ? clockOf(choice) : undefined}
                                    label={
                                        choice.id === phoneZone
                                            ? `${choice.city} · ${t("settings.time.thisPhone")}`
                                            : choice.city
                                    }
                                    onPress={() => {
                                        setHome({ db, zone: choice.id });
                                    }}
                                    selected={choice.id === selected}
                                    value={largeText ? undefined : clockOf(choice)}
                                />
                            </View>
                        ))}
                    </SettingsCard>
                )}
            </AreaPage>
        </>
    );
}
