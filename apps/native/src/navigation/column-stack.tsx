import { useFocusEffect, useIsFocused, useNavigation, useRoute } from "expo-router";
import type { NativeStackNavigationOptions, NativeStackNavigationProp } from "expo-router";
import {
    CompositionContext,
    useCompositionRegistry,
} from "expo-router/build/fork/native-stack/composition-options/index";
import { IsFocusedContext } from "expo-router/build/react-navigation/core/useIsFocused";
import { LocalRouteParamsContext } from "expo-router/build/Route";
import { NativeStackView } from "expo-router/native-stack";
import { NavigationProvider } from "expo-router/react-navigation";
import type { ParamListBase } from "expo-router/react-navigation";
import { useState } from "react";
import type { Dispatch, ReactNode, SetStateAction } from "react";
import { BackHandler } from "react-native";

import { useOnChange } from "@/lib/lifecycle";

import type { PageParams } from "./page-router";

type Navigation = NativeStackNavigationProp<ParamListBase>;
type Options = NativeStackNavigationOptions;

export interface ColumnPage {
    content: ReactNode;
    key: string;
    /** Options the page sets for itself, with `Stack.Screen`, a toolbar or a search bar, go over these. */
    options: Options;
    params?: PageParams;
}

interface ColumnStackProps {
    /** The header's back or a swipe asked to leave this page, and `count - 1` more under it. */
    onPop: (key: string, count: number) => void;
    pages: readonly ColumnPage[];
    /** The page whose back leads out of the column: the system asks, and the page stays until the screen goes. */
    stays?: string;
}

type PageOptions = Readonly<Record<string, Options>>;

/** Nothing in a column listens to its transitions. */
const noEvents = () => undefined;
const NO_PARAMS = {};
const neverPreloaded = () => false;

/**
 * A native stack for one column of a wide screen, with a header, back and search of its own, as a UIKit split view
 * column has. The router only keeps navigators that have route files, so this draws its native stack view from a list
 * of pages the screen holds itself.
 */
export function ColumnStack({ onPop, pages, stays }: ColumnStackProps) {
    const navigation = useNavigation<Navigation>();
    const route = useRoute();
    const focused = useIsFocused();
    const [own, setOwn] = useState<PageOptions>({});
    const routes = pages.map(({ key, params }) => ({ ...route, key, params }));
    const composed = useCompositionRegistry(routes);
    const covering = pages.length > 1 && stays === undefined ? pages.at(-1)?.key : undefined;
    // iOS has no such button. Android asks here before the screen's own stack, which would leave the whole screen.
    useFocusEffect(() => {
        if (covering === undefined) {
            return;
        }
        const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
            onPop(covering, 1);
            return true;
        });
        return () => subscription.remove();
    });
    const descriptors = Object.fromEntries(
        pages.map(({ content, key, options, params }, index) => {
            const page = { ...route, key, params };
            return [
                key,
                {
                    navigation,
                    options: Object.assign({}, options, own[key], ...(composed.registry[key] ?? [])),
                    render: () => (
                        <PageScope
                            focused={focused && index === pages.length - 1}
                            navigation={navigation}
                            params={params}
                            route={page}
                            setOwn={setOwn}
                        >
                            {content}
                        </PageScope>
                    ),
                    route: page,
                },
            ];
        })
    );
    return (
        <CompositionContext value={composed.contextValue}>
            <NativeStackView
                descriptors={descriptors}
                emit={noEvents}
                isPreloaded={neverPreloaded}
                isRemovalPrevented={(key) => key === stays}
                pop={(count, key) => onPop(key, count)}
                state={{ index: pages.length - 1, routes }}
            />
        </CompositionContext>
    );
}

interface PageScopeProps {
    children: ReactNode;
    /** On top of its column, on a screen that has the focus. */
    focused: boolean;
    navigation: Navigation;
    params?: PageParams;
    route: ReturnType<typeof useRoute>;
    setOwn: Dispatch<SetStateAction<PageOptions>>;
}

/** A page's own focus: the screen's does not change when another page covers it in the column. */
class PageFocus {
    private focused: boolean;
    private readonly listeners = { blur: new Set<() => void>(), focus: new Set<() => void>() };

    constructor(focused: boolean) {
        this.focused = focused;
    }

    get now() {
        return this.focused;
    }

    add(type: "blur" | "focus", listener: () => void) {
        this.listeners[type].add(listener);
        return () => this.listeners[type].delete(listener);
    }

    set(focused: boolean) {
        this.focused = focused;
        for (const listener of this.listeners[focused ? "focus" : "blur"]) {
            listener();
        }
    }
}

/** What a route gives its page: its params, its focus, and a navigation object whose options reach its own header. */
function PageScope({ children, focused, navigation: screen, params, route, setOwn }: PageScopeProps) {
    const [focus] = useState(() => new PageFocus(focused));
    useOnChange([focused], ([next]) => {
        focus.set(next);
        return undefined;
    });
    // State, not a render value: `Stack.Screen` sets its options again whenever this object changes.
    const [navigation] = useState<Navigation>(() => ({
        ...screen,
        // SAFETY: focus and blur carry no data, which the event map's types lose once the name is generic.
        addListener: (type, listener) =>
            type === "focus" || type === "blur"
                ? focus.add(type, listener as () => void)
                : screen.addListener(type, listener),
        isFocused: () => focus.now,
        setOptions: (options) => setOwn((all) => ({ ...all, [route.key]: { ...all[route.key], ...options } })),
    }));
    return (
        <NavigationProvider navigation={navigation} route={route}>
            <IsFocusedContext value={focused}>
                <LocalRouteParamsContext value={params ?? NO_PARAMS}>{children}</LocalRouteParamsContext>
            </IsFocusedContext>
        </NavigationProvider>
    );
}
