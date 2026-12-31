import { requireNativeView } from "expo";
import { useIsFocused, useNavigation, usePreventRemove, useRoute } from "expo-router";
import type { NativeStackNavigationProp } from "expo-router";
import { StackActions } from "expo-router/react-navigation";
import type { ParamListBase, RouteProp } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import type { Ref } from "react";
import type { ViewProps } from "react-native";
import { StyleSheet } from "react-native";

import { useMirror } from "@/lib/lifecycle";

import type { TilePage as TilePageBase, TileParams } from "./tile-page";

export type { TileParams } from "./tile-page";

interface NativePage {
    close: () => Promise<void>;
}

interface NativePageProps extends ViewProps {
    focused: boolean;
    onClosed: () => void;
    ref: Ref<NativePage>;
    tile: string;
}

const NativePageView = requireNativeView<NativePageProps>("TileTransition", "TilePage");

function Flight({ routeKey, tile }: { routeKey: string; tile: string }) {
    const navigation = useNavigation<NativeStackNavigationProp<ParamListBase>>();
    const focused = useIsFocused();
    const page = useRef<NativePage>(null);
    const [leave, setLeave] = useState<(() => void) | null>(null);

    // The stack drops a popped screen at once, so the page flies home first and leaves the stack when it lands.
    usePreventRemove(focused && leave === null, ({ data: { action }, repeat }) => {
        const flight = action.type === "GO_BACK" || action.type === "POP" ? page.current : null;
        const leaveNow = () => setLeave(() => repeat);
        if (flight === null) {
            leaveNow();
            return;
        }
        flight.close().catch(leaveNow);
    });

    // A commit after the prevention lowers, for the reason `use-discard-guard.android.ts` gives.
    useMirror([leave], ([go]) => {
        go?.();
    });

    return (
        <NativePageView
            focused={focused}
            onClosed={() => {
                // Named by key: a tile tapped while this page was landing has already put another one on top.
                setLeave(() => () => {
                    navigation.dispatch({
                        ...StackActions.pop(),
                        source: routeKey,
                        target: navigation.getState().key,
                    });
                });
            }}
            pointerEvents="none"
            ref={page}
            style={styles.flight}
            tile={tile}
        />
    );
}

export const TilePage: typeof TilePageBase = ({ children }) => {
    const { key, params } = useRoute<RouteProp<{ page: TileParams | undefined }>>();
    return (
        <>
            {children}
            {params?.tile === undefined ? null : <Flight routeKey={key} tile={params.tile} />}
        </>
    );
};

const styles = StyleSheet.create({ flight: { height: 0, position: "absolute", width: 0 } });
