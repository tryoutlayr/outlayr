import { useIsFocused, useRouter } from "expo-router";
import type { ComponentType, ReactNode } from "react";
import { useRef, useState } from "react";
import { Platform, View } from "react-native";
import type { SearchBarCommands } from "react-native-screens";

import { LinkRow } from "@/components/list/list-row";
import { AreaRow } from "@/components/settings/area-row";
import { AreaTilePair } from "@/components/settings/area-tile";
import { InviteFriendsRow } from "@/components/settings/invite-row";
import { KeyboardRoom } from "@/components/settings/keyboard-room";
import { useRowReveal } from "@/components/settings/row-focus";
import { SettingsCard } from "@/components/settings/settings-card";
import { SettingsScreen } from "@/components/settings/settings-screen";
import { SettingsSearchBar } from "@/components/settings/settings-search-bar";
import { SheetSearchBar } from "@/components/settings/sheet-search-bar";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";
import { useTranslation } from "@/i18n/context";
import { useAuthSession } from "@/lib/auth-session";
import { useOnChange } from "@/lib/lifecycle";
import { useProductNews } from "@/lib/product-news";
import { ColumnStack } from "@/navigation/column-stack";
import { ListDetail } from "@/navigation/list-detail";
import type { PageParams } from "@/navigation/page-router";
import { useStackChrome } from "@/navigation/stack-chrome";
import { useTabsBottom } from "@/navigation/tab-bar";
import { TileLink } from "@/navigation/tile-link";
import { useWideSplit } from "@/navigation/wide-split";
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
import { useAreaColors } from "@/theme/use-area-colors";
import type { SettingsArea } from "@/theme/use-area-colors";
import { useColors } from "@/theme/use-colors";
import { useMaterialColors } from "@/theme/use-material-colors";
import { useTourAutoStart } from "@/tour/use-tour-auto-start";
import { useTourTarget } from "@/tour/use-tour-target";

import { paneTarget } from "./pane-pages";
import type { AreaPath } from "./pane-pages";
import type { SettingsSearchEntry } from "./search-index";
import { matchingSettings, settingsSearchHref, settingsToBrowse, settingsTrail } from "./search-index";
import { SettingsPane } from "./settings-pane";
import type { PanePage } from "./settings-pane";
import { usePageHandover } from "./use-page-handover";

const TILE_RADIUS = 20;

/** Help is a row, and rows push. */
type TileHref = Exclude<AreaPath, "/settings/account" | "/settings/help" | "/settings/invite">;

// `display: none` keeps the list mounted (and its scroll offset) without taking layout space.
const HIDDEN = { display: "none" } as const;

const FIRST_AREA: PanePage = { key: "first", path: "/settings/log" satisfies AreaPath };
const LIST = "settings";
const GROW = { flexGrow: 1 } as const;

function Group({ children, title, wide }: { children: ReactNode; title: string; wide: boolean }) {
    return (
        <View className={wide ? "gap-1" : "gap-2.5"}>
            <Text
                accessibilityRole="header"
                className={cn(
                    "text-footnote font-sans-semibold text-muted",
                    wide ? "px-2.5 pt-2" : "-mb-0.5 px-1 pt-3.5"
                )}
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
    /** Whether its page is beside the home, which then draws a row. Null on a phone, where the tile grows into it. */
    selected: boolean | null;
}

function Tile({ Face, area, onPress, page, selected }: TileProps) {
    const { ground } = useAreaColors(area);
    const testID = `tile-${area}`;
    if (selected !== null) {
        return <Face onPress={onPress} selected={selected} testID={testID} />;
    }
    return (
        <TileLink color={ground} href={page} style={GROW}>
            <Face testID={testID} />
        </TileLink>
    );
}

/** Two areas side by side, or one under the other in the list of a wide screen. */
function Pair({ children, wide }: { children: readonly [ReactNode, ReactNode]; wide: boolean }) {
    return wide ? children : <AreaTilePair>{children}</AreaTilePair>;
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
    const split = useWideSplit();
    const focused = useIsFocused();
    const [wasWide, setWasWide] = useState(split);
    // A sheet can belong to the page in the pane, which has to outlive a fold until the sheet closes.
    const wide = split || (wasWide && !focused);
    if (wide !== wasWide) {
        setWasWide(wide);
    }
    const chrome = useStackChrome();
    const m3 = useMaterialColors();
    const colors = useColors();
    const tabsBottom = useTabsBottom();
    // What the pane holds, kept while the screen is narrow: unfolding or turning it back returns to the same page.
    const [pages, setPages] = useState<readonly PanePage[]>([FIRST_AREA]);
    const opened = useRef(0);
    const productNews = useProductNews();
    const hasSession = useAuthSession().billingId !== null;

    const { reveal, scrollRef } = useRowReveal();
    const automation = useTourTarget("settings.integrations", TILE_RADIUS, reveal);
    useTourAutoStart("settings", true);

    const [area] = pages;
    const selected = wide ? area?.path : undefined;
    const paged = (path: string, params?: PageParams): PanePage => {
        opened.current += 1;
        return { key: `${path}#${opened.current}`, params, path };
    };
    const select = (path: AreaPath) => setPages([paged(path)]);

    usePageHandover({
        leaving: pages.length === 1 && area === FIRST_AREA ? [] : pages,
        onArrive: (arriving) => {
            const [first] = arriving;
            const target = first && paneTarget(first.path);
            if (target === undefined) {
                setPages([FIRST_AREA]);
                return;
            }
            const under = target.area === first?.path ? [] : [paged(target.area)];
            setPages([...under, ...arriving.map(({ params, path }) => paged(path, params))]);
        },
    });

    const tile = (page: TileHref) => ({
        onPress: () => select(page),
        page,
        selected: wide ? selected === page : null,
    });

    const searchRef = useRef<SearchBarCommands>(null);
    const [query, setQuery] = useState("");
    const [searchOpen, setSearchOpen] = useState(false);
    /** A new one empties Android's field, which holds its own text. */
    const [searches, setSearches] = useState(0);

    const leaveSearch = () => {
        setQuery("");
        setSearches((count) => count + 1);
        setSearchOpen(false);
    };
    // The two layouts have different fields, and neither takes over what the other was doing.
    useOnChange([wide], () => {
        leaveSearch();
        return undefined;
    });

    const openEntry = (entry: SettingsSearchEntry) => {
        const path = String(entry.target.page);
        const target = wide ? paneTarget(path) : undefined;
        if (target !== undefined) {
            searchRef.current?.cancelSearch();
            leaveSearch();
            const page = paged(path, "row" in entry.target ? { focus: entry.id } : undefined);
            setPages(target.area === path ? [page] : [paged(target.area), page]);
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
        <SettingsScreen gutter={16} scrollRef={scrollRef}>
            <ProfileRow
                onPress={() => (wide ? select("/settings/account") : router.push("/settings/account"))}
                selected={selected === "/settings/account"}
            />
            <QuickSwitches />
            <Group title={t("settings.home.group.money")} wide={wide}>
                <Tile Face={LedgerTile} area="ledger" {...tile("/settings/log")} />
                <Pair wide={wide}>
                    <Tile Face={MoneyTile} area="money" {...tile("/settings/money")} />
                    <View className="grow" collapsable={false} ref={automation}>
                        <Tile Face={AutomationTile} area="automation" {...tile("/settings/integrations")} />
                    </View>
                </Pair>
            </Group>
            <Group title={t("settings.home.group.yours")} wide={wide}>
                <Pair wide={wide}>
                    <Tile Face={AppearanceTile} area="appearance" {...tile("/settings/appearance")} />
                    <Tile Face={NotificationsTile} area="notifications" {...tile("/settings/notifications")} />
                </Pair>
            </Group>
            <Group title={t("settings.home.group.calm")} wide={wide}>
                <Pair wide={wide}>
                    <Tile Face={PrivacyTile} area="privacy" {...tile("/settings/privacy")} />
                    <Tile Face={DataTile} area="data" {...tile("/settings/data")} />
                </Pair>
            </Group>
            {wide ? (
                <View className="gap-1 pt-1">
                    <AreaRow
                        area="help"
                        icon="HelpCircle"
                        onPress={() => select("/settings/help")}
                        selected={selected === "/settings/help"}
                        title={t("settings.section.help")}
                    />
                    <InviteFriendsRow
                        onPress={() => select("/settings/invite")}
                        selected={selected === "/settings/invite"}
                    />
                </View>
            ) : (
                <View className="pt-3">
                    <SettingsCard>
                        <LinkRow
                            icon="HelpCircle"
                            onPress={() => router.push("/settings/help")}
                            title={t("settings.section.help")}
                        />
                        <InviteFriendsRow />
                    </SettingsCard>
                </View>
            )}
        </SettingsScreen>
    );

    const body = (
        <>
            {wide && Platform.OS === "android" ? (
                // Android has one app bar menu at a time, and a page opened in the pane takes the search out of it.
                <View className="bg-m3-surface px-4 pb-3">
                    <KeyboardRoom surface={m3.surface} />
                    <SheetSearchBar
                        key={searches}
                        onChangeText={setQuery}
                        placeholder={t("nav.search")}
                        value={query}
                    />
                </View>
            ) : (
                <SettingsSearchBar
                    onChangeText={setQuery}
                    onClear={() => setQuery("")}
                    onOpenChange={setSearchOpen}
                    placeholder={t("nav.search")}
                    ref={searchRef}
                    underTitle={wide}
                    waitsInHeader={!wide}
                />
            )}
            {/* Kept mounted so its scroll offset survives a search, but out of the way. */}
            <View className="flex-1" style={searching ? HIDDEN : undefined}>
                {home}
            </View>
            {trimmedQuery.length > 0 ? results : null}
            {searching && trimmedQuery.length === 0 ? browse : null}
        </>
    );

    if (!wide) {
        return body;
    }
    // Rows do not show through behind the title and its search field. Android's bar is solid already.
    const solidBar = Platform.OS === "ios" && {
        headerShadowVisible: false,
        headerStyle: { backgroundColor: colors.background },
        headerTransparent: false,
    };
    return (
        <View className="bg-background flex-1" style={{ paddingTop: tabsBottom }}>
            <ListDetail
                detail={
                    <SettingsPane
                        onBack={(key, count) =>
                            setPages((open) =>
                                open.at(-1)?.key === key ? open.slice(0, Math.max(1, open.length - count)) : open
                            )
                        }
                        onOpen={(path, params) => setPages((open) => [...open, paged(path, params)])}
                        onReplace={(key, path, params) =>
                            setPages((open) => {
                                if (open.at(-1)?.key !== key) {
                                    return open;
                                }
                                const under = open.findIndex((page) => page.path === path);
                                return under === -1
                                    ? [...open.slice(0, -1), paged(path, params)]
                                    : open.slice(0, under + 1);
                            })
                        }
                        pages={pages}
                    />
                }
                list={
                    <ColumnStack
                        onPop={() => router.back()}
                        pages={[
                            // Under the list, so the system draws its own back button over it.
                            { content: null, key: "behind", options: { title: t("nav.tab.runway") } },
                            {
                                content: body,
                                key: LIST,
                                options: { ...chrome.titled(t("settings.screenTitle")), ...solidBar },
                            },
                        ]}
                        stays={LIST}
                    />
                }
            />
        </View>
    );
}
