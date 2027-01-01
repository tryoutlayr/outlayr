import { LegendList } from "@legendapp/list/react-native";
import type { LegendListRef } from "@legendapp/list/react-native";
import { FAVOURITE_CURRENCY_LIMIT } from "@outlayr/money/favourite-currencies";
import { useDeferredValue, useRef, useState } from "react";
import { Platform, View } from "react-native";
import type { HostInstance, StyleProp, ViewInstance, ViewStyle } from "react-native";
import Animated, { FadeIn, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

import { currencyPickerRows } from "@/domain/currency-picker-rows";
import type { CurrencyCode, CurrencyPickerRow } from "@/domain/currency-picker-rows";
import { useLanguage } from "@/i18n/context";
import { useLatest, useMirror, useOnChange, useTimers } from "@/lib/lifecycle";
import { EASE_DISSOLVE, EASE_OUT } from "@/theme/motion";

import { CurrencyHint, CurrencyRow, CurrencyRowCopy, CurrencySectionHeader, onSurface } from "./currency-picker-row";

// One fade keyed on the query, not one per row: a per-row fade also fires on every row scrolling into view.
const RESULTS_SETTLE = FadeIn.duration(180).easing(EASE_DISSOLVE.factory()).reduceMotion(ReduceMotion.System);

// Android keeps one list for every query, without the fade. In a Compose sheet, a list removed on each quick keystroke
// crashes the draw, and after a slow cold start the first fade can stay stuck at invisible.
const KEEPS_LIST = Platform.OS === "android";

const TRAVEL = {
    duration: 260,
    easing: EASE_OUT,
    reduceMotion: ReduceMotion.System,
} as const;

// A toggle the cap refuses never changes `favourites`, so the landing that ends a travel would never arrive.
const TRAVEL_ABANDON_MS = 700;

interface Travel {
    code: CurrencyCode;
    /** The landing is measured once these rows are replaced. */
    departed: readonly CurrencyPickerRow[];
    height: number;
    left: number;
    selected: boolean;
    top: number;
    width: number;
    wrapperTop: number;
}

interface CurrencyPickerListProps {
    contentContainerStyle?: StyleProp<ViewStyle>;
    favourites: readonly string[];
    onSelect: (code: string) => void;
    /** `null` while no database is open, so favouriting is absent rather than dead. */
    onToggleFavourite: ((code: string, favourite: boolean) => void) | null;
    query: string;
    selected: string;
    style?: StyleProp<ViewStyle>;
    /** What the list and its rows are painted on, where that is not the screen's background. */
    surface?: string;
}

// Virtualised, not `@expo/ui`'s SwiftUI `List`, which mounts every child: one ~550ms commit for 165 currencies.
// Legend List has no item layout animation, so a favourited row's move is drawn by flying a copy from where it
// stood to where it landed. A landing outside the visible range just moves at once.
export function CurrencyPickerList({
    favourites,
    query: typed,
    selected,
    onSelect,
    onToggleFavourite,
    style,
    surface,
    contentContainerStyle,
}: CurrencyPickerListProps) {
    const { language } = useLanguage();
    // Drawing a search takes longer than the gap between two quick letters. Deferred, the letters in between are
    // dropped, not drawn one after the other behind the typing.
    const query = useDeferredValue(typed);
    const rows: readonly CurrencyPickerRow[] = currencyPickerRows(favourites, query, language);
    // The list is rebuilt for these inputs; a primitive key keeps the landing watcher off the array's identity.
    const rowsKey = JSON.stringify([favourites, query, language]);

    // A row keeps the handlers it was drawn with, and a form's change with what is typed in it.
    const select = useLatest(onSelect);
    const toggle = useLatest(onToggleFavourite);

    const full = favourites.length >= FAVOURITE_CURRENCY_LIMIT;

    const listRef = useRef<LegendListRef>(null);
    const wrapperRef = useRef<ViewInstance>(null);
    const [travel, setTravel] = useState<Travel | null>(null);
    const travelled = useSharedValue(0);
    const timers = useTimers();

    // What a new list would have reset; a row swiped open closes itself.
    useOnChange([query], () => {
        if (!KEEPS_LIST) {
            return;
        }
        setTravel(null);
        void listRef.current?.scrollToOffset({ animated: false, offset: 0 });
    });

    const travelStyle = useAnimatedStyle(() => ({
        transform: [{ translateY: travelled.value }],
    }));

    // Legend List types its container refs as `any` and returns nothing for an unrendered index.
    const containerAt = (index: number): HostInstance | undefined => listRef.current?.getState().elementAtIndex(index);

    const lift = (code: CurrencyCode) => {
        const wrapper = wrapperRef.current;
        const container = containerAt(rows.findIndex((row) => row.key === code));
        if (wrapper === null || !container) {
            return;
        }
        wrapper.measureInWindow((wrapperLeft, wrapperTop) => {
            container.measureInWindow((left, top, width, height) => {
                travelled.value = 0;
                const departing: Travel = {
                    code,
                    departed: rows,
                    height,
                    left: left - wrapperLeft,
                    selected: code === selected,
                    top: top - wrapperTop,
                    width,
                    wrapperTop,
                };
                setTravel(departing);
                timers.after(TRAVEL_ABANDON_MS, () => setTravel((current) => (current === departing ? null : current)));
            });
        });
    };

    useMirror([rowsKey, travel, travelled], () => {
        if (travel === null || rows === travel.departed) {
            return;
        }
        // A frame after the commit, so the containers have taken their new places.
        return timers.frame(() => {
            const state = listRef.current?.getState();
            const index = rows.findIndex((row) => row.key === travel.code);
            // Legend List's own visible range: outside it there is nothing to fly to.
            if (state === undefined || index < state.start || index > state.end) {
                setTravel(null);
                return;
            }
            const container: HostInstance | undefined = state.elementAtIndex(index);
            if (!container) {
                setTravel(null);
                return;
            }
            container.measureInWindow((_left, top) => {
                travelled.value = withTiming(top - travel.wrapperTop - travel.top, TRAVEL, (finished) => {
                    if (finished) {
                        scheduleOnRN(setTravel, null);
                    }
                });
            });
        });
    });

    useMirror([query], () => {
        if (KEEPS_LIST) {
            void listRef.current?.scrollToOffset({ animated: false, offset: 0 });
        }
    });

    const toggleFavourite =
        onToggleFavourite === null
            ? null
            : (code: CurrencyCode, favourite: boolean) => {
                  // A search is one flat list, so the row keeps its place.
                  if (query.trim() === "") {
                      lift(code);
                  }
                  toggle.current?.(code, favourite);
              };

    return (
        <View className="bg-background flex-1" ref={wrapperRef} style={[onSurface(surface), style]}>
            <Animated.View
                className="flex-1"
                entering={KEEPS_LIST ? undefined : RESULTS_SETTLE}
                key={KEEPS_LIST ? undefined : query}
            >
                <LegendList
                    contentContainerStyle={contentContainerStyle}
                    contentInsetAdjustmentBehavior="automatic"
                    // SAFETY: Legend List widens its `data` generic on the way in; `rows` is already narrowed.
                    data={rows as CurrencyPickerRow[]}
                    // A container re-renders only on its own item or `extraData`, so without this the departed row is
                    // never told the copy has landed and stays held back, and the tick stays where it was.
                    extraData={`${travel?.code} ${selected}`}
                    // Separate pools: recycling across header, hint and row layouts is what makes a mixed list stutter.
                    getItemType={(row: CurrencyPickerRow) => row.kind}
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    keyExtractor={(row: CurrencyPickerRow) => row.key}
                    // Android's entry sheet claims every vertical drag unless the list opts in.
                    nestedScrollEnabled
                    // A copy in flight is pinned to where the list stood when it took off.
                    onScroll={travel === null ? undefined : () => setTravel(null)}
                    // Mounting its rows is most of what a search costs. iPhone mounts a new list for each anyway.
                    recycleItems={KEEPS_LIST}
                    ref={listRef}
                    renderItem={({ item: row }: { item: CurrencyPickerRow }) => {
                        if (row.kind === "header") {
                            return <CurrencySectionHeader section={row.section} />;
                        }
                        if (row.kind === "hint") {
                            return <CurrencyHint />;
                        }
                        return (
                            <CurrencyRow
                                code={row.code}
                                favourite={row.favourite}
                                full={full}
                                last={row.last}
                                onPress={() => select.current(row.code)}
                                onToggleFavourite={
                                    toggleFavourite === null ? null : () => toggleFavourite(row.code, row.favourite)
                                }
                                query={query}
                                selected={row.code === selected}
                                surface={surface}
                                travelling={row.code === travel?.code}
                            />
                        );
                    }}
                />
            </Animated.View>
            {travel === null ? null : (
                <Animated.View
                    className="absolute"
                    pointerEvents="none"
                    style={[
                        {
                            height: travel.height,
                            left: travel.left,
                            top: travel.top,
                            width: travel.width,
                        },
                        travelStyle,
                    ]}
                >
                    <CurrencyRowCopy code={travel.code} selected={travel.selected} surface={surface} />
                </Animated.View>
            )}
        </View>
    );
}
