import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import type { ComponentType } from "react";
import { useRef, useState } from "react";
import { View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { LinkRow, SettingsSection } from "@/components/list/list-row";
import { AccountPanel } from "@/components/settings/account-panel";
import { InviteFriendsRow } from "@/components/settings/invite-row";
import { PaneRowContext } from "@/components/settings/row-focus";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { Text } from "@/components/text";
import type { TranslationKey } from "@/i18n/catalog";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useProductNews } from "@/lib/product-news";
import { ListDetail } from "@/navigation/list-detail";
import { selectedOrFirst, useWideSplit } from "@/navigation/wide-split";
import { AppearanceSettings } from "@/screens/settings/appearance";
import { DataSettings } from "@/screens/settings/data";
import { HelpSettings } from "@/screens/settings/help";
import { Integrations } from "@/screens/settings/integrations";
import { LogSettings } from "@/screens/settings/log";
import { MoneySettings } from "@/screens/settings/money";
import { Notifications } from "@/screens/settings/notifications";
import { PrivacySettings } from "@/screens/settings/privacy";
import { useTourAutoStart } from "@/tour/use-tour-auto-start";
import { useTourScrollReveal } from "@/tour/use-tour-scroll-reveal";
import { useTourTarget } from "@/tour/use-tour-target";

import type { SettingsSearchEntry } from "./search-index";
import { matchingSettings, SETTINGS_SEARCH_ENTRIES, settingsSearchHref } from "./search-index";

/** The areas, in the order the list draws them. A wide screen opens one beside the list. */
const AREAS = [
    { Component: LogSettings, icon: "Landmark", page: "/settings/log", title: "settings.section.ledger" },
    { Component: MoneySettings, icon: "Coins01", page: "/settings/money", title: "settings.section.money" },
    {
        Component: Integrations,
        icon: "Plug",
        page: "/settings/integrations",
        title: "settings.row.integrations",
    },
    {
        Component: AppearanceSettings,
        icon: "SwatchBook",
        page: "/settings/appearance",
        title: "settings.section.appearance",
    },
    {
        Component: Notifications,
        icon: "Bell",
        page: "/settings/notifications",
        title: "settings.row.notifications",
    },
    { Component: PrivacySettings, icon: "ScanFace", page: "/settings/privacy", title: "settings.section.privacy" },
    { Component: DataSettings, icon: "FileInput", page: "/settings/data", title: "settings.section.data" },
    { Component: HelpSettings, icon: "Lifebuoy", page: "/settings/help", title: "settings.section.help" },
] as const satisfies readonly {
    Component: ComponentType;
    icon: SettingsIconName;
    page: Href;
    title: TranslationKey;
}[];

type AreaHref = (typeof AREAS)[number]["page"];

const AREA_PAGES: readonly AreaHref[] = AREAS.map((area) => area.page);

const isAreaPage = (href: Href): href is AreaHref => AREA_PAGES.some((page) => page === href);

const TOUR_PAGE: AreaHref = "/settings/integrations";

// `display: none` keeps the list mounted (and its scroll offset) without taking layout space.
const HIDDEN = { display: "none" } as const;

export function Settings() {
    const router = useRouter();
    const t = useTranslation();
    const wide = useWideSplit();
    // Which page sits in the detail pane, not which screen is pushed: a pick survives a rotation back to narrow.
    // `visit` remounts the pane, so a second search result on the same page scrolls to its own row.
    const [pane, setPane] = useState<{ page: string | null; row?: string; visit: number }>({ page: null, visit: 0 });
    const productNews = useProductNews();
    const hasSession = useAuthSession().billingId !== null;

    const { onScroll, reveal, scrollRef } = useTourScrollReveal();
    const integrations = useTourTarget("settings.integrations", 0, reveal);
    useTourAutoStart("settings", true);

    const selected = wide ? selectedOrFirst(pane.page, AREA_PAGES) : null;
    const Detail = selected === null ? undefined : AREAS.find((area) => area.page === selected)?.Component;
    const select = (page: string, row?: string) => setPane(({ visit }) => ({ page, row, visit: visit + 1 }));
    const open = (page: AreaHref) => {
        if (wide) {
            select(page);
            return;
        }
        router.push(page);
    };

    const searchRef = useRef<SearchBarCommands>(null);
    const [query, setQuery] = useState("");

    const openResult = (entry: SettingsSearchEntry) => {
        const { page } = entry.target;
        if (wide && isAreaPage(page)) {
            searchRef.current?.cancelSearch();
            setQuery("");
            select(page, "row" in entry.target ? entry.id : undefined);
            return;
        }
        router.push(settingsSearchHref(entry));
    };

    const trimmedQuery = query.trim();
    const searching = trimmedQuery.length > 0;
    const matchedEntries = matchingSettings(t, trimmedQuery, hasSession).filter(
        (entry) => entry.id !== "notificationsProductNews" || productNews.kind === "ready"
    );
    const sectionOrder = new Map<TranslationKey, number>();
    for (const [index, entry] of SETTINGS_SEARCH_ENTRIES.entries()) {
        if (!sectionOrder.has(entry.section)) {
            sectionOrder.set(entry.section, index);
        }
    }
    const groups = new Map<TranslationKey, SettingsSearchEntry[]>();
    for (const entry of matchedEntries) {
        const rows = groups.get(entry.section);
        if (rows === undefined) {
            groups.set(entry.section, [entry]);
        } else {
            rows.push(entry);
        }
    }
    const sections = [...groups.entries()].sort(([a], [b]) => (sectionOrder.get(a) ?? 0) - (sectionOrder.get(b) ?? 0));

    const searchBar = (
        <SettingsSearchBar
            onChangeText={setQuery}
            onClear={() => setQuery("")}
            placeholder={t("nav.search")}
            ref={searchRef}
        />
    );

    const results = (
        <SettingsScreen keyboardShouldPersistTaps="handled">
            {matchedEntries.length === 0 ? (
                <Text className="text-muted text-subtitle pt-8 text-center">
                    {t("settings.search.empty", { query: trimmedQuery })}
                </Text>
            ) : (
                sections.map(([section, rows]) => (
                    <SettingsSection key={section} title={t(section)}>
                        {rows.map((entry) => {
                            const trail = entry.trail?.map((key) => t(key)).join(" › ");
                            return (
                                <LinkRow
                                    detail={trail === "" ? undefined : trail}
                                    icon={entry.icon}
                                    key={entry.id}
                                    onPress={() => openResult(entry)}
                                    title={t(entry.title)}
                                />
                            );
                        })}
                    </SettingsSection>
                ))
            )}
        </SettingsScreen>
    );

    const list = (
        <SettingsScreen onScroll={onScroll} scrollRef={scrollRef}>
            <AccountPanel />
            <InviteFriendsRow />
            <SettingsSection>
                {AREAS.map(({ icon, page, title }) => (
                    <View collapsable={false} key={page} ref={page === TOUR_PAGE ? integrations : undefined}>
                        <LinkRow icon={icon} onPress={() => open(page)} selected={selected === page} title={t(title)} />
                    </View>
                ))}
            </SettingsSection>
        </SettingsScreen>
    );

    const body = (
        <>
            {searchBar}
            {/* Kept mounted so its scroll offset and onScroll survive a search, but out of the way. */}
            <View className="flex-1" style={searching ? HIDDEN : undefined}>
                {list}
            </View>
            {searching ? results : null}
        </>
    );

    if (Detail === undefined) {
        return body;
    }
    return (
        <ListDetail
            detail={
                <PaneRowContext value={pane.row}>
                    <Detail key={`${selected}:${pane.visit}`} />
                </PaneRowContext>
            }
            list={body}
            selection={{ select, selectedId: selected }}
        />
    );
}
