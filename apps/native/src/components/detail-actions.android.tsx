import type { MenuAction } from "@expo/ui/community/menu";
import { Icon } from "@expo/ui/jetpack-compose";
import { Pressable, View } from "react-native";

import { MaterialHost } from "@/components/material-host";
import { MaterialMenu } from "@/components/material-menu";
import { useInDetailPane } from "@/navigation/list-detail";
import { withAlpha } from "@/theme/shade";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { DetailActionsProps } from "./detail-actions";
import { actionDrawable, toolbarDrawable } from "./toolbar-icon-sources";
import type { ToolbarIconName } from "./toolbar-icon-sources";

const ICON_SIZE = 24;
const PRESSED_ALPHA = 0.1;
const BUTTON = "size-12 items-center justify-center overflow-hidden rounded-full";

/** One header glyph, drawn from the drawable the Android header uses for the same action. */
function Glyph({ color, name }: { color: string; name: ToolbarIconName }) {
    return (
        <MaterialHost matchContents>
            <Icon size={ICON_SIZE} source={toolbarDrawable(name)} tint={color} />
        </MaterialHost>
    );
}

/** A header's actions as a compact icon row: a screen rendered in a detail pane cannot own the header's toolbar. */
export function DetailActions({ actions, menu }: DetailActionsProps) {
    const inDetailPane = useInDetailPane();
    const m3 = useMaterialColors();
    if (!inDetailPane) {
        return null;
    }

    const buttons = actions.map(({ destructive, icon, id, label, onPress }) => {
        const drawable = actionDrawable(icon);
        return (
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                android_ripple={{ color: withAlpha(m3.onSurface, PRESSED_ALPHA) }}
                className={BUTTON}
                key={id}
                onPress={onPress}
            >
                {drawable === null ? null : (
                    <Glyph color={destructive === true ? m3.error : m3.onSurfaceVariant} name={drawable} />
                )}
            </Pressable>
        );
    });

    const more = menu !== undefined && menu.actions.length > 0 ? menu : null;
    const moreActions: MenuAction[] =
        more === null
            ? []
            : more.actions.map((action) => ({
                  attributes: action.destructive ? { destructive: true } : undefined,
                  id: action.id,
                  title: action.label,
              }));

    return (
        <View className="flex-row items-center gap-1">
            {buttons}
            {more === null ? null : (
                <MaterialMenu
                    accessibilityLabel={more.label}
                    actions={moreActions}
                    onPressAction={(id) => more.actions.find((action) => action.id === id)?.onPress()}
                    renderTrigger={({ pressed }) => (
                        <View
                            className={BUTTON}
                            importantForAccessibility="no-hide-descendants"
                            pointerEvents="none"
                            style={{ opacity: pressed ? 0.6 : 1 }}
                        >
                            <Glyph color={m3.onSurfaceVariant} name="more" />
                        </View>
                    )}
                />
            )}
        </View>
    );
}
