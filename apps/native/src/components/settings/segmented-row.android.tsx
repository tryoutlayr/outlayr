import { View } from "react-native";

import { ListItemFrame, ListItemIcon, ListItemText } from "@/components/list/material-list-item";
import { SegmentedControl } from "@/components/settings/segmented-control";
import { Text } from "@/components/text";

import type { SegmentedRowProps } from "./segmented-row";

export type { SegmentedRowProps } from "./segmented-row";

export function SegmentedRow({ icon, onChange, options, title, value }: SegmentedRowProps) {
    const note = options.find((option) => option.value === value)?.note;
    return (
        <ListItemFrame>
            <View className="flex-1 gap-2 py-2">
                <View className="flex-row items-center gap-4">
                    <ListItemIcon icon={icon} />
                    <ListItemText title={title} />
                </View>
                <SegmentedControl onChange={onChange} options={options} value={value} />
                {note ? <Text className="text-caption text-m3-on-surface-variant leading-5">{note}</Text> : null}
            </View>
        </ListItemFrame>
    );
}
