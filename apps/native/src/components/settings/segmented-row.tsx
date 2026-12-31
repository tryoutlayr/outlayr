import { useState } from "react";
import { View } from "react-native";

import { useInCard } from "@/components/list/card-rows";
import { RowShell } from "@/components/list/row-shell";
import { SegmentedControl } from "@/components/settings/segmented-control";
import type { SettingsIconName } from "@/components/settings/settings-icons";
import { useAccessibilityTextSize } from "@/hooks/use-accessibility-text-size";

export interface SegmentedRowProps {
    /** In a card, the line above the row. */
    divider?: boolean;
    icon: SettingsIconName;
    onChange: (value: number) => void;
    /** The selected option's `note` shows under the row. */
    options: readonly { label: string; note?: string; value: number }[];
    title: string;
    value: number;
}

export function SegmentedRow({ divider, icon, onChange, options, title, value }: SegmentedRowProps) {
    const largeText = useAccessibilityTextSize();
    // Sticky: once the pill moves below, the title gets the full width and fits, so re-measuring would flip it back.
    const [titleWraps, setTitleWraps] = useState(false);
    const note = options.find((option) => option.value === value)?.note;
    const inCard = useInCard();
    const stacked = inCard || largeText || titleWraps;
    const picker = <SegmentedControl inline={!stacked} onChange={onChange} options={options} value={value} />;
    return stacked ? (
        <RowShell
            below={<View className={inCard ? "w-full" : "w-full pt-3"}>{picker}</View>}
            detail={note}
            divider={divider}
            flush
            icon={icon}
            title={title}
        />
    ) : (
        <RowShell
            detail={note}
            divider={divider}
            icon={icon}
            onTitleLines={(lines) => {
                if (lines > 1) {
                    setTitleWraps(true);
                }
            }}
            title={title}
            titleLines={2}
        >
            {picker}
        </RowShell>
    );
}
