import { isPerson } from "@outlayr/money/account-kind";
import { Text } from "react-native";

import type { Account } from "@/data/accounts-core";
import { useColors } from "@/theme/use-colors";

import type { CategoryIconType } from "./category-icon";
import { CategoryIconTile } from "./category-icon-tile";

const WORDS = /[^\p{L}\p{N}]+/u;

/** "Ana María" reads "AM", "Pedro" reads "P". */
function initials(name: string): string {
    const words = name.trim().split(WORDS).filter(Boolean);
    const letters = [words[0], words.length > 1 ? words.at(-1) : undefined].map((word) => [...(word ?? "")][0] ?? "");
    return letters.join("").toLocaleUpperCase();
}

function initialsGlyph(name: string) {
    function Initials({ color, size }: { color: string; size: number }) {
        return (
            <Text allowFontScaling={false} className="font-sans-semibold" style={{ color, fontSize: size * 0.8 }}>
                {initials(name)}
            </Text>
        );
    }
    return Initials;
}

interface AccountTileProps {
    account: Pick<Account, "customColor" | "emoji" | "icon" | "imageColor" | "imageUri" | "kind" | "name">;
    future?: boolean;
    light?: boolean;
    radius?: number;
    size: number;
    type?: CategoryIconType;
}

// The paywall stays light in dark mode, so its tiles use that light ink instead of the theme foreground.
const LIGHT_INK = "#17150F";

export function AccountTile({ account, future, light = false, radius, size, type = "solid" }: AccountTileProps) {
    const colors = useColors();
    const fallback = light ? LIGHT_INK : colors.foreground;
    const color = account.imageColor ?? account.customColor ?? fallback;
    if (isPerson(account)) {
        return (
            <CategoryIconTile
                color={account.customColor ?? fallback}
                future={future}
                glyph={initialsGlyph(account.name)}
                icon={null}
                light={light}
                radius={radius}
                size={size}
                type={type}
            />
        );
    }
    return (
        <CategoryIconTile
            color={color}
            emoji={account.emoji}
            future={future}
            icon={account.icon}
            imageUri={account.imageUri}
            light={light}
            radius={radius}
            size={size}
            type={type}
        />
    );
}
