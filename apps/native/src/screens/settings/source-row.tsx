import { Icon, Switch } from "@expo/ui/jetpack-compose";
import { View } from "react-native";

import { ListItemBody, ListItemFrame } from "@/components/list/material-list-item";
import { MaterialHost } from "@/components/material-host";
import { Text } from "@/components/text";

const LINE_BREAKS = /\s*\n\s*/g;

interface SourceRowProps {
    label: string;
    lines: number;
    on: boolean;
    onToggle: (on: boolean) => void;
    text: string;
}

/** An app or a sender with the last thing it said. Goes in a `SettingsCard`. */
export function SourceRow({ label, lines, on, onToggle, text }: SourceRowProps) {
    return (
        <ListItemFrame
            accessibilityLabel={label}
            accessibilityRole="switch"
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(!on)}
            twoLine
        >
            <ListItemBody
                trailing={
                    <View importantForAccessibility="no-hide-descendants">
                        <MaterialHost matchContents>
                            <Switch value={on}>
                                {on ? (
                                    <Switch.ThumbContent>
                                        <Icon size={Switch.DefaultIconSize} source={{ uri: "nano_done" }} />
                                    </Switch.ThumbContent>
                                ) : null}
                            </Switch>
                        </MaterialHost>
                    </View>
                }
            >
                <Text className="text-m3-on-surface text-subtitle font-sans-semibold">{label}</Text>
                <Text className="text-m3-on-surface-variant text-footnote" numberOfLines={lines}>
                    {text.replaceAll(LINE_BREAKS, " · ")}
                </Text>
            </ListItemBody>
        </ListItemFrame>
    );
}
