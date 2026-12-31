import ComputerIcon from "@hugeicons/core-free-icons/ComputerIcon";
import Moon02Icon from "@hugeicons/core-free-icons/Moon02Icon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import { chooseTheme, readTheme, subscribeTheme, THEMES } from "@outlayr/shared/theme";
import { useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";

import { matching, PaletteList, rowIcon } from "./list";
import { usePalette } from "./pages";

const THEME_ICONS = { dark: Moon02Icon, light: Sun03Icon, system: ComputerIcon } as const;

export function ThemePage() {
    const { close, query } = usePalette();
    const { appearance } = useIntlayer("dashboard-settings");
    const theme = useSyncExternalStore(subscribeTheme, readTheme, () => "system" as const);
    return (
        <PaletteList
            groups={matching(
                [
                    {
                        heading: appearance.theme,
                        key: "theme",
                        rows: THEMES.map((value) => ({
                            checked: value === theme,
                            icon: rowIcon(THEME_ICONS[value]),
                            label: appearance[value].value,
                            run: () => {
                                close();
                                chooseTheme(value);
                            },
                            value: `theme-${value}`,
                            verb: "choose",
                        })),
                    },
                ],
                query
            )}
        />
    );
}
