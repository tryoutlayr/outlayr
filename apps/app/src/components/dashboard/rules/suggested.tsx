import { Button } from "panelui-web/button";
import { useIntlayer } from "react-intlayer";

import type { Suggestion } from "@/lib/rules";

import { Empty } from "../home/empty";
import { CategoryBadge, ConditionChip } from "./parts";

export function SuggestedTable({
    onAdd,
    onDismiss,
    suggestions,
}: {
    onAdd: (suggestion: Suggestion) => void;
    onDismiss: (suggestion: Suggestion) => void;
    suggestions: readonly Suggestion[];
}) {
    const { columns, suggested } = useIntlayer("dashboard-rules");
    if (suggestions.length === 0) {
        return (
            <Empty
                body={suggested.emptyLine}
                columns={[
                    { bar: "w-24 sm:w-40", lead: true },
                    { bar: "w-28", className: "max-sm:hidden" },
                    { align: "end", bar: "w-16 sm:w-24" },
                ]}
                head={[columns.rule, columns.outcome, ""]}
                kind="list"
                title={suggested.emptyTitle}
            />
        );
    }
    return (
        <div className="flex min-w-0 flex-col">
            {suggestions.map((suggestion) => (
                <div
                    className="border-border flex min-w-0 flex-col gap-2 border-t px-4 py-3 first:border-t-0 sm:flex-row sm:items-center sm:gap-4"
                    key={suggestion.key}
                >
                    <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="text-app-body font-medium wrap-break-word">{suggestion.name}</span>
                        <span className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
                            <ConditionChip condition={{ field: "merchant", op: "contains", value: suggestion.value }} />
                            <span className="text-muted-foreground text-app-caption dash-figure">
                                {suggested.pickedOf({
                                    picked: String(suggestion.picked),
                                    total: String(suggestion.entries),
                                })}
                            </span>
                        </span>
                    </div>
                    <div className="min-w-0 sm:max-w-[30%]">
                        <CategoryBadge id={suggestion.categoryId} />
                    </div>
                    <div className="flex justify-end gap-2 sm:flex-none">
                        <Button
                            className="text-muted-foreground"
                            onClick={() => onDismiss(suggestion)}
                            size="sm"
                            variant="ghost"
                        >
                            {suggested.dismiss}
                        </Button>
                        <Button onClick={() => onAdd(suggestion)} size="sm" variant="outline">
                            {suggested.add}
                        </Button>
                    </div>
                </div>
            ))}
        </div>
    );
}
