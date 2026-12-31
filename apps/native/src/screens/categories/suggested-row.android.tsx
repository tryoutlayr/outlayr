import PlusSignIcon from "@hugeicons-pro/core-stroke-rounded/PlusSignIcon";
import { HugeiconsIcon } from "@hugeicons/react-native";

import { CategoryTile } from "@/components/category-tile";
import { MaterialListItem } from "@/components/list/material-list-item";
import { presetLabel } from "@/data/categories-core";
import { useTranslation } from "@/i18n/context";
import { useMaterialColors } from "@/theme/use-material-colors";

import type { SuggestedRowProps } from "./suggested-row";

export function SuggestedRow({ color, onAdd, preset }: SuggestedRowProps) {
    const t = useTranslation();
    const m3 = useMaterialColors();
    const name = presetLabel(preset.name, t);
    return (
        <MaterialListItem
            accessibilityLabel={`${t("categories.addCategory")}, ${name}`}
            accessibilityRole="button"
            leading={<CategoryTile color={color} emoji={null} icon={preset.icon} />}
            onPress={() => onAdd(preset)}
            title={name}
            trailing={<HugeiconsIcon color={m3.onSurface} icon={PlusSignIcon} size={20} strokeWidth={2} />}
        />
    );
}
