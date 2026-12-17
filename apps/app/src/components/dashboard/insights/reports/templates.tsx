import { Button } from "@/components/ui/button";

import { stepStyle } from "../parts";
import type { Definition } from "./model";
import type { ReportWords } from "./words";

export interface Template {
    definition: Definition;
    name: string;
}

/** A template only picks the shape of a report; its measure, accounts and tags start plain. */
const templateDefinition = (
    definition: Partial<Definition> & Pick<Definition, "columns" | "range" | "rows">
): Definition => ({
    accounts: [],
    measure: "spending",
    tags: [],
    ...definition,
});

export function templatesOf(currentKey: string, words: ReportWords): Template[] {
    const { empty } = words.copy;
    const year = currentKey.slice(0, 4);
    const thisYear = { from: `${year}-01`, to: currentKey };
    return [
        {
            definition: templateDefinition({ columns: "month", range: { last: 6 }, rows: "category" }),
            name: empty.templates.monthByCategory.value,
        },
        {
            definition: templateDefinition({
                columns: "month",
                measure: "net",
                range: { last: 12 },
                rows: "category",
            }),
            name: empty.templates.monthlyNet.value,
        },
        {
            definition: templateDefinition({ columns: "none", range: thisYear, rows: "merchant" }),
            name: empty.templates.merchants.value,
        },
        {
            definition: templateDefinition({
                columns: "month",
                measure: "count",
                range: { last: 6 },
                rows: "account",
            }),
            name: empty.templates.entryCount.value,
        },
    ];
}

interface TemplateListProps {
    onBuild: (definition: Definition) => void;
    templates: readonly Template[];
    words: ReportWords;
}

export function TemplateList({ onBuild, templates, words }: TemplateListProps) {
    const { copy } = words;
    return (
        <section aria-label={copy.library.templates.value} className="flex min-w-0 flex-col">
            <div className="flex min-h-[54px] items-center">
                <h3 className="text-app-title min-w-0 font-semibold">{copy.library.templates}</h3>
            </div>
            <ul className="m-0 list-none p-0">
                {templates.map((template, index) => (
                    <li
                        className="border-app-rule flex min-h-[54px] items-center justify-between gap-3 border-t py-2"
                        data-report="row"
                        key={template.name}
                        style={stepStyle(index)}
                    >
                        <span className="text-app-body min-w-0 wrap-anywhere">{template.name}</span>
                        <Button onClick={() => onBuild(template.definition)} size="sm" type="button" variant="ghost">
                            {copy.library.useTemplate}
                        </Button>
                    </li>
                ))}
            </ul>
        </section>
    );
}
