import { View } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { ListItemBody, ListItemFrame, ListItemIcon, ListItemText } from "@/components/list/material-list-item";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { Text } from "@/components/text";
import { cn } from "@/components/tw";

import type { SegmentedRowProps } from "./segmented-row";

export type { SegmentedRowProps } from "./segmented-row";

export function SegmentedRow({ divider, icon, onChange, options, title, value }: SegmentedRowProps) {
    const inCard = useInCard();
    const note = options.find((option) => option.value === value)?.note;
    return (
        <ListItemFrame>
            <View className={cn("flex-1", inCard ? "pb-3" : "gap-2 py-2")}>
                <View className={cn("flex-row items-center", inCard ? "gap-3" : "gap-4")}>
                    <ListItemBody divider={divider} leading={<ListItemIcon icon={icon} />}>
                        <ListItemText title={title} />
                    </ListItemBody>
                </View>
                <SegmentedControl onChange={onChange} options={options} value={value} />
                {note ? <Text className="text-caption text-m3-on-surface-variant leading-5">{note}</Text> : null}
            </View>
        </ListItemFrame>
    );
}
