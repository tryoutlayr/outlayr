import { useIntlayer } from "react-intlayer";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";

import { SegmentedTabs } from "../reports/segmented";
import { CONTROL } from "../shell/control";
import { MEASURES } from "./options";
import type { Measure } from "./options";

function useMeasureChange(onChange: (measure: Measure) => void) {
    return (next: string | null) => {
        const picked = MEASURES.find((measure) => measure === next);
        if (picked) {
            onChange(picked);
        }
    };
}

/** The Year measure switch: shadcn Tabs on wider screens and a Select inside the chart header on phones. */
export function MeasureTabs({
    className,
    measure,
    onChange,
}: {
    className?: string;
    measure: Measure;
    onChange: (measure: Measure) => void;
}) {
    const copy = useIntlayer("dashboard-insights-year");
    return (
        <SegmentedTabs
            ariaLabel={copy.measure.label.value}
            className={className}
            nowrap
            onChange={onChange}
            options={MEASURES.map((each) => ({ label: copy.measure[each], value: each }))}
            value={measure}
        />
    );
}

export function MeasureSelect({ measure, onChange }: { measure: Measure; onChange: (measure: Measure) => void }) {
    const copy = useIntlayer("dashboard-insights-year");
    const onPick = useMeasureChange(onChange);
    const options = MEASURES.map((each) => ({ label: copy.measure[each], value: each }));
    return (
        <Select items={options} onValueChange={onPick} value={measure}>
            <SelectTrigger aria-label={copy.measure.label.value} className={cn(CONTROL, "min-w-0")}>
                <SelectValue placeholder={copy.measure[measure].value}>{copy.measure[measure]}</SelectValue>
            </SelectTrigger>
            <SelectContent align="end">
                {options.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                        {option.label}
                    </SelectItem>
                ))}
            </SelectContent>
        </Select>
    );
}
