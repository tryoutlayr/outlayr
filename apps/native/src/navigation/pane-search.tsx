import type { ComponentProps, ReactNode } from "react";
import { StyleSheet } from "react-native";
import { ScreenStack, ScreenStackHeaderSearchBarView, ScreenStackItem, SearchBar } from "react-native-screens";

export interface PaneSearchProps {
    autoCapitalize?: ComponentProps<typeof SearchBar>["autoCapitalize"];
    children: ReactNode;
    onChangeText: (text: string) => void;
    placeholder: string;
    value: string;
}

/**
 * Native search for a page in a detail pane. The list beside it owns the screen's header and its search, so the pane
 * gets a navigation bar of its own, as a UIKit split view column has.
 */
export function PaneSearch({ autoCapitalize, children, onChangeText, placeholder }: PaneSearchProps) {
    return (
        <ScreenStack style={styles.fill}>
            <ScreenStackItem
                activityState={2}
                headerConfig={{
                    backgroundColor: "transparent",
                    children: (
                        <ScreenStackHeaderSearchBarView>
                            <SearchBar
                                autoCapitalize={autoCapitalize}
                                hideWhenScrolling={false}
                                onCancelButtonPress={() => onChangeText("")}
                                onChangeText={(event) => onChangeText(event.nativeEvent.text)}
                                placeholder={placeholder}
                            />
                        </ScreenStackHeaderSearchBarView>
                    ),
                    hideShadow: true,
                    title: "",
                    translucent: true,
                }}
                screenId="pane-search"
                style={StyleSheet.absoluteFill}
            >
                {children}
            </ScreenStackItem>
        </ScreenStack>
    );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
