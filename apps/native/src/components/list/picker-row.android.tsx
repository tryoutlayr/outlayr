import { MenuView } from "@expo/ui/community/menu";
import type { MenuAction, MenuComponentRef, NativeActionEvent } from "@expo/ui/community/menu";
import { useRef, useState } from "react";
import { View } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { ListItemBody, ListItemFrame, ListItemIcon, ListItemText } from "@/components/list/material-list-item";
import type { PickerRowProps, PickerValue } from "@/components/list/picker-row";
import { useScreenSize } from "@/navigation/screen-frame";
import { useIsDark } from "@/theme/use-is-dark";

export type { PickerRowProps, PickerValue } from "@/components/list/picker-row";

/** What is beside the text in a card, icon included, until it is measured. */
const AROUND_TEXT = 97;

/**
 * The SwiftUI `Picker` has no Android view, and mounting it is a fatal Fabric crash.
 * Swatches are dropped: a dropdown item only takes an image source for its icon.
 */
export function PickerRow<T extends PickerValue>({
    attention = false,
    icon,
    leading,
    title,
    detail,
    options,
    value,
    onChange,
}: PickerRowProps<T>) {
    const isDark = useIsDark();
    const menu = useRef<MenuComponentRef>(null);
    const inCard = useInCard();
    const screen = useScreenSize();
    const [room, setRoom] = useState(screen.width - AROUND_TEXT);
    const selected = options.find((option) => option.value === value);

    const actions: MenuAction[] = options.map((option) => ({
        id: String(option.value),
        state: option.value === value ? "on" : "off",
        title: option.label,
    }));

    const onPressAction = ({ nativeEvent }: NativeActionEvent) => {
        const picked = options.find((option) => String(option.value) === nativeEvent.event);
        if (picked) {
            onChange(picked.value);
        }
    };

    // The menu wraps the text: its Compose host sizes to content anyway, and M3 anchors a list item's menu there.
    // The row already announces the value, so the anchor stays out of TalkBack.
    return (
        <ListItemFrame
            accessibilityLabel={selected ? `${title}, ${selected.label}` : title}
            accessibilityRole="button"
            onPress={() => menu.current?.show()}
            twoLine
        >
            <ListItemBody leading={leading ?? (icon ? <ListItemIcon icon={icon} /> : undefined)}>
                <View className="items-start" onLayout={({ nativeEvent }) => setRoom(nativeEvent.layout.width)}>
                    <MenuView
                        actions={actions}
                        colorScheme={isDark ? "dark" : "light"}
                        onPressAction={onPressAction}
                        ref={menu}
                    >
                        {/* A card's text shrinks to its own width, so it needs the row's, not one that hugs it. */}
                        <View
                            importantForAccessibility="no-hide-descendants"
                            style={inCard ? { width: room } : undefined}
                        >
                            <ListItemText attention={attention} supporting={[selected?.label, detail]} title={title} />
                        </View>
                    </MenuView>
                </View>
            </ListItemBody>
        </ListItemFrame>
    );
}
