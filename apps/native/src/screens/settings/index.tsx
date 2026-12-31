import { useRouter } from "expo-router";
import type { Href } from "expo-router";
import type { ComponentType, ReactNode } from "react";
import { useRef, useState } from "react";
import { View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { LinkRow } from "@/components/list/list-row";
import { AreaTilePair } from "@/components/settings/area-tile";
import { InviteFriendsRow } from "@/components/settings/invite-row";
import { PaneRowContext } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { Text } from "@/components/text";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useProductNews } from "@/lib/product-news";
import { ListDetail } from "@/navigation/list-detail";
import { TileLink } from "@/navigation/tile-link";
import { selectedOrFirst, useWideSplit } from "@/navigation/wide-split";
import { AppearanceSettings } from "@/screens/settings/appearance";
import { DataSettings } from "@/screens/settings/data";
import { HelpSettings } from "@/screens/settings/help";
import { AutomationTile } from "@/screens/settings/home/automation-tile";
import { ProfileRow } from "@/screens/settings/home/profile-row";
import { QuickSwitches } from "@/screens/settings/home/quick-switches";
import {
    AppearanceTile,
    DataTile,
    LedgerTile,
    MoneyTile,
    NotificationsTile,
    PrivacyTile,
} from "@/screens/settings/home/tiles";
import type { HomeTileProps } from "@/screens/settings/home/tiles";
import { Integrations } from "@/screens/settings/integrations";
import { LogSettings } from "@/screens/settings/log";
import { MoneySettings } from "@/screens/settings/money";
import { Notifications } from "@/screens/settings/notifications";
import { PrivacySettings } from "@/screens/settings/privacy";
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";
import { useTourAutoStart } from "@/tour/use-tour-auto-start";
import { useTourScrollReveal } from "@/tour/use-tour-scroll-reveal";
import { useTourTarget } from "@/tour/use-tour-target";

import type { SettingsSearchEntry } from "./search-index";
import { matchingSettings, settingsSearchHref, settingsToBrowse, settingsTrail } from "./search-index";

const TILE_RADIUS = 20;

/** The pages a wide screen opens beside the home, in the home's own order. */
const AREAS = {
    "/settings/log": LogSettings,
    "/settings/money": MoneySettings,
    "/settings/integrations": Integrations,
    "/settings/appearance": AppearanceSettings,
    "/settings/notifications": Notifications,
    "/settings/privacy": PrivacySettings,
    "/settings/data": DataSettings,
    "/settings/help": HelpSettings,
} as const satisfies Partial<Record<Extract<Href, string>, ComponentType>>;

type AreaHref = keyof typeof AREAS;
/** Help is a row, and rows push. */
type TileHref = Exclude<AreaHref, "/settings/help">;

// SAFETY: `Object.keys` widens to string[]; these are that object's own keys.
const AREA_PAGES = Object.keys(AREAS) as AreaHref[];

const asAreaPage = (href: Href | string | null) => AREA_PAGES.find((page) => page === href);

// `display: none` keeps the list mounted (and its scroll offset) without taking layout space.
const HIDDEN = { display: "none" } as const;

const GROW = { flexGrow: 1 } as const;

function Group({ children, title }: { children: ReactNode; title: string }) {
    return (
        <View className="gap-2.5">
            <Text
                accessibilityRole="header"
                className="text-footnote font-sans-semibold text-muted -mb-0.5 px-1 pt-3.5"
            >
                {title}
            </Text>
            {children}
        </View>
    );
}

interface TileProps {
    Face: ComponentType<HomeTileProps>;
    area: SettingsArea;
    onPress: () => void;
    page: TileHref;
    /** Whether its page is beside the home. Null on a phone, where the tile grows into the page instead. */
    selected: boolean | null;
}

function Tile({ Face, area, onPress, page, selected }: TileProps) {
    const colors = useColors();
    const { ground } = useAreaColors(area);
    const beside = selected !== null;
    const link = (
        <TileLink
            color={ground}
            href={page}
            onPress={
                beside
                    ? (event) => {
                          event.preventDefault();
                          onPress();
                      }
                    : undefined
            }
            style={GROW}
        >
            <Face testID={`tile-${area}`} {...(beside && { accessibilityState: { selected } })} />
        </TileLink>
    );
    if (!beside) {
        return link;
    }
    return (
        <View
            className="grow rounded-[24px] border-2 p-0.5"
            style={{ borderColor: selected ? colors.foreground : "transparent", borderCurve: "continuous" }}
        >
            {link}
        </View>
    );
}

function EntryRow({ entry, onPress }: { entry: SettingsSearchEntry; onPress: (entry: SettingsSearchEntry) => void }) {
    const t = useTranslation();
    return (
        <LinkRow detail={settingsTrail(t, entry) || undefined} onPress={() => onPress(entry)} title={t(entry.title)} />
    );
}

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
    const automation = useTourTarget("settings.integrations", TILE_RADIUS, reveal);
    useTourAutoStart("settings", true);

    const selected = wide ? asAreaPage(selectedOrFirst(pane.page, AREA_PAGES)) : undefined;
    const Detail = selected === undefined ? undefined : AREAS[selected];
    const select = (page: string, row?: string) => setPane(({ visit }) => ({ page, row, visit: visit + 1 }));

    const tile = (page: TileHref) => ({
        onPress: () => select(page),
        page,
        selected: wide ? selected === page : null,
    });

    const searchRef = useRef<SearchBarCommands>(null);
    const [query, setQuery] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);

    const openEntry = (entry: SettingsSearchEntry) => {
        const page = asAreaPage(entry.target.page);
        if (wide && page !== undefined) {
            searchRef.current?.cancelSearch();
            setQuery("");
            setSearchOpen(false);
            select(page, "row" in entry.target ? entry.id : undefined);
            return;
        }
        router.push(settingsSearchHref(entry));
    };

    const trimmedQuery = query.trim();
    const searching = searchOpen || trimmedQuery.length > 0;
    const isReachable = (entry: SettingsSearchEntry) =>
        entry.id !== "notificationsProductNews" || productNews.kind === "ready";
    const matches = matchingSettings(t, trimmedQuery, hasSession).filter(isReachable);

    const browse = (
        <SettingsScreen gutter={16} keyboardShouldPersistTaps="handled">
            {settingsToBrowse(hasSession).map(({ entries, title }) => (
                <SettingsCard key={title} title={t(title)}>
                    {entries.filter(isReachable).map((entry) => (
                        <EntryRow entry={entry} key={entry.id} onPress={openEntry} />
                    ))}
                </SettingsCard>
            ))}
        </SettingsScreen>
    );

    const results = (
        <SettingsScreen gutter={16} keyboardShouldPersistTaps="handled">
            {matches.length === 0 ? (
                <Text accessibilityLiveRegion="polite" className="text-muted text-subtitle px-1 pt-3">
                    {t("settings.search.empty", { query: trimmedQuery })}
                </Text>
            ) : (
                <View className="pt-2.5">
                    <SettingsCard>
                        {matches.map((entry) => (
                            <EntryRow entry={entry} key={entry.id} onPress={openEntry} />
                        ))}
                    </SettingsCard>
                </View>
            )}
        </SettingsScreen>
    );

    const home = (
        <SettingsScreen gutter={16} onScroll={onScroll} scrollRef={scrollRef}>
            <ProfileRow />
            <QuickSwitches />
            <Group title={t("settings.home.group.money")}>
                <Tile Face={LedgerTile} area="ledger" {...tile("/settings/log")} />
                <AreaTilePair>
                    <Tile Face={MoneyTile} area="money" {...tile("/settings/money")} />
                    <View className="grow" collapsable={false} ref={automation}>
                        <Tile Face={AutomationTile} area="automation" {...tile("/settings/integrations")} />
                    </View>
                </AreaTilePair>
            </Group>
            <Group title={t("settings.home.group.yours")}>
                <AreaTilePair>
                    <Tile Face={AppearanceTile} area="appearance" {...tile("/settings/appearance")} />
                    <Tile Face={NotificationsTile} area="notifications" {...tile("/settings/notifications")} />
                </AreaTilePair>
            </Group>
            <Group title={t("settings.home.group.calm")}>
                <AreaTilePair>
                    <Tile Face={PrivacyTile} area="privacy" {...tile("/settings/privacy")} />
                    <Tile Face={DataTile} area="data" {...tile("/settings/data")} />
                </AreaTilePair>
            </Group>
            <View className="pt-3">
                <SettingsCard>
                    <LinkRow
                        icon="HelpCircle"
                        onPress={() => (wide ? select("/settings/help") : router.push("/settings/help"))}
                        selected={selected === "/settings/help"}
                        title={t("settings.section.help")}
                    />
                    <InviteFriendsRow />
                </SettingsCard>
            </View>
        </SettingsScreen>
    );

    const body = (
        <>
            <SettingsSearchBar
                onChangeText={setQuery}
                onClear={() => setQuery("")}
                onOpenChange={setSearchOpen}
                placeholder={t("nav.search")}
                ref={searchRef}
                waitsInHeader
            />
            {/* Kept mounted so its scroll offset and onScroll survive a search, but out of the way. */}
            <View className="flex-1" style={searching ? HIDDEN : undefined}>
                {home}
            </View>
            {trimmedQuery.length > 0 ? results : null}
            {searching && trimmedQuery.length === 0 ? browse : null}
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
            selection={{ select, selectedId: selected ?? null }}
        />
    );
}
