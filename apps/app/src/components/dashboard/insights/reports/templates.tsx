import ArrowRight01Icon from "@hugeicons/core-free-icons/ArrowRight01Icon";

import { Glyph } from "@/components/dashboard/accounts/glyph";

import type { Definition } from "./model";
import { dimensionIcon } from "./toolbar";
import type { ReportWords } from "./words";

export interface Template {
    caption: string;
    definition: Definition;
    name: string;
}

/** A template only picks the shape of a report; its measure, accounts and tags start plain. */
const templateDefinition = (definition: Pick<Definition, "columns" | "range" | "rows">): Definition => ({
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
            caption: empty.templates.sixMonths.value,
            definition: templateDefinition({ columns: "month", range: { last: 6 }, rows: "category" }),
            name: empty.templates.monthByCategory.value,
        },
        {
            caption: empty.templates.thisYear.value,
            definition: templateDefinition({ columns: "none", range: thisYear, rows: "merchant" }),
            name: empty.templates.merchants.value,
        },
        {
            caption: empty.templates.thisYear.value,
            definition: templateDefinition({ columns: "quarter", range: thisYear, rows: "tag" }),
            name: empty.templates.tagsByQuarter.value,
        },
    ];
}

interface TemplateListProps {
    onBuild: (definition: Definition) => void;
    templates: readonly Template[];
    title: string;
}

export function TemplateList({ onBuild, templates, title }: TemplateListProps) {
    return (
        <section aria-label={title} className="flex min-w-0 flex-col">
            <h2 className="text-app-body font-medium">{title}</h2>
            <div className="border-border divide-border mt-2 grid divide-y border-t sm:grid-cols-3 sm:divide-x sm:divide-y-0">
                {templates.map((template) => (
                    <button
                        className="hover:bg-app-hover focus-visible:ring-ring group flex min-w-0 items-center gap-3 py-3 text-start outline-none focus-visible:ring-2"
                        key={template.name}
                        onClick={() => onBuild(template.definition)}
                        type="button"
                    >
                        <span className="bg-app-fill text-muted-foreground rounded-app-sm grid size-8 shrink-0 place-items-center">
                            <Glyph icon={dimensionIcon(template.definition.rows)} size={15} />
                        </span>
                        <span className="min-w-0 flex-1">
                            <span className="text-app-label block font-medium">{template.name}</span>
                            <span className="text-muted-foreground text-app-caption block">{template.caption}</span>
                        </span>
                        <Glyph
                            className="text-muted-foreground group-hover:text-foreground shrink-0"
                            icon={ArrowRight01Icon}
                            size={16}
                        />
                    </button>
                ))}
            </div>
        </section>
    );
}
