import { View } from "react-native";

import { CategoryIconTile } from "@/components/category-icon-tile";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";

export const STATED = "font-sans-medium text-[19px] leading-[28px] tracking-tight text-grammar";

export function StatedScope({
    color,
    emoji,
    icon,
    name,
    tile = true,
}: {
    color: string | null;
    emoji: string | null | undefined;
    icon: string | null | undefined;
    name: string;
    tile?: boolean;
}) {
    return (
        <View className="flex-row items-center gap-1.5">
            {tile ? <CategoryIconTile color={color ?? "#767676"} emoji={emoji} icon={icon} size={22} /> : null}
            <Text className={cn(STATED, "text-foreground")}>{name}</Text>
        </View>
    );
}
