import { useIntlayer } from "react-intlayer";

import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

import { CONTROL } from "../shell/control";
import { MEASURES } from "./options";
import type { Measure } from "./options";

const TRIGGER =
    "text-muted-foreground hover:text-app-ink data-active:bg-app-group data-active:text-app-ink rounded-app-xs text-app-label h-7 min-w-0 flex-none px-2.5 font-medium whitespace-nowrap group-data-[variant=default]/tabs-list:data-active:shadow-(--shadow-app-segment)";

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
    const onPick = useMeasureChange(onChange);
    return (
        <Tabs className={cn("min-w-0 gap-0", className)} onValueChange={onPick} value={measure}>
            <TabsList
                aria-label={copy.measure.label.value}
                className="bg-app-rail rounded-app-sm inline-flex h-auto w-fit gap-0.5 p-[3px] group-data-horizontal/tabs:h-auto"
                variant="default"
            >
                {MEASURES.map((each) => (
                    <TabsTrigger className={TRIGGER} key={each} value={each}>
                        {copy.measure[each]}
                    </TabsTrigger>
                ))}
            </TabsList>
        </Tabs>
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
