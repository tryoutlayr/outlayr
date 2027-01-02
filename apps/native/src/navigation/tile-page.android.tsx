import { requireNativeView } from "expo";
import { useIsFocused, useNavigation, usePreventRemove, useRoute, useRouter } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import type { NavigationAction, ParamListBase, RouteProp } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import type { Ref } from "react";
import type { ViewProps } from "react-native";
import { StyleSheet } from "react-native";

import { useMirror } from "@/lib/lifecycle";

import { openedFromTile } from "./opened-from-tile";
import type { TilePage as TilePageBase, TileParams } from "./tile-page";

export type { TileParams } from "./tile-page";

interface NativePage {
    close: () => Promise<void>;
    /** Brings the page back if the pop just dispatched never removes it. */
    expectPop: () => Promise<void>;
}

interface NativePageProps extends ViewProps {
    focused: boolean;
    onClosed: () => void;
    ref: Ref<NativePage>;
    tile: string;
}

const NativePageView = requireNativeView<NativePageProps>("TileTransition", "TilePage");

/** A pop of several pages lands further back than the tile. */
function leavesOnlyThisPage({ payload, type }: NavigationAction): boolean {
    return type === "GO_BACK" || (type === "POP" && (!payload || !("count" in payload) || payload.count === 1));
}

function Flight({ routeKey, tile }: { routeKey: string; tile: string }) {
    const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
    const router = useRouter();
    const focused = useIsFocused();
    const page = useRef<NativePage>(null);
    const [leave, setLeave] = useState<(() => void) | null>(null);
    const closing = useRef(false);

    // Named by key: a tile tapped while this page was landing has already put another one on top.
    const popThisPage = () => {
        navigation.dispatch({
            ...StackActions.pop(),
            source: routeKey,
            target: navigation.getState().key,
        });
    };

    // The stack drops a popped screen at once, so the page flies home first and leaves the stack when it lands.
    usePreventRemove(focused && leave === null, ({ data: { action }, repeat }) => {
        const flight = leavesOnlyThisPage(action) ? page.current : null;
        if (flight === null) {
            setLeave(() => repeat);
            return;
        }
        if (closing.current) {
            // As on any other page, a second Back is for the screen below; a second tap on the app bar's arrow is not.
            // `repeat` would miss that screen: Settings lives in a stack inside the tabs.
            if (action.type === "GO_BACK") {
                setLeave(() => () => {
                    popThisPage();
                    router.back();
                });
            }
            return;
        }
        closing.current = true;
        flight.close().catch(() => setLeave(() => repeat));
    });

    // A commit after the prevention lowers, for the reason `use-discard-guard.android.ts` gives.
    useMirror([leave], ([go]) => {
        if (go !== null) {
            go();
            // Rejects when the pop has already taken the view away, which is the usual case.
            page.current?.expectPop().catch(() => undefined);
        }
    });

    // A screen opened over the page cuts its close short, so the next Back is a first one again.
    useMirror([focused], () => {
        closing.current = false;
    });

    return (
        <NativePageView
            focused={focused}
            onClosed={() => setLeave((current) => current ?? popThisPage)}
            pointerEvents="none"
            ref={page}
            style={styles.flight}
            tile={tile}
        />
    );
}

export const TilePage: typeof TilePageBase = ({ children }) => {
    const route = useRoute<RouteProp<{ page: TileParams | undefined }>>();
    const tile = openedFromTile(route);
    return (
        <>
            {children}
            {tile === undefined ? null : <Flight routeKey={route.key} tile={tile} />}
        </>
    );
};

const styles = StyleSheet.create({ flight: { height: 0, position: "absolute", width: 0 } });
