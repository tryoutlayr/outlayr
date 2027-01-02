import { View } from "react-native";

import { cn } from "@/components/tw";

export type DayKind = "covered" | "entries" | "nothing";

const MARK = {
    covered: "border-muted border-[1.5px] border-dashed",
    entries: "bg-income",
    nothing: "border-income border-[1.5px]",
} as const satisfies Record<DayKind, string>;

/** The bar under a day, and the square beside its name in the legend. */
export function DayMark({ kind, legend = false }: { kind: DayKind; legend?: boolean }) {
    return <View className={cn(legend ? "h-3 w-3.5 rounded-[3px]" : "h-[7px] w-[21px] rounded-[2px]", MARK[kind])} />;
}
