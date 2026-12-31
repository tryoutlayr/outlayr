import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";
import { Pressable } from "react-native";

import { CategoryTile } from "@/components/category-tile";
import { RowShell } from "@/components/list/row-shell";
import { presetLabel } from "@/data/categories-core";
import type { SuggestedCategoryPreset } from "@/data/categories-core";
import { useTranslation } from "@/i18n/context";
import { useColors } from "@/theme/use-colors";

export interface SuggestedRowProps {
    color: string;
    onAdd: (preset: SuggestedCategoryPreset) => void;
    preset: SuggestedCategoryPreset;
}

export function SuggestedRow({ color, onAdd, preset }: SuggestedRowProps) {
    const t = useTranslation();
    const colors = useColors();
    const name = presetLabel(preset.name, t);
    return (
        <Pressable
            accessibilityLabel={`${t("categories.addCategory")}, ${name}`}
            accessibilityRole="button"
            className="active:opacity-60"
            onPress={() => onAdd(preset)}
        >
            <RowShell leading={<CategoryTile color={color} emoji={null} icon={preset.icon} />} title={name}>
                <HugeiconsIcon color={colors.foreground} icon={PlusSignIcon} size={20} strokeWidth={2} />
            </RowShell>
        </Pressable>
    );
}
