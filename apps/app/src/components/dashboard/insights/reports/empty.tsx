import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import { Button } from "panelui-web/button";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Empty } from "@/components/dashboard/home/empty";

import type { Definition } from "./model";
import { TemplateList, templatesOf } from "./templates";
import type { ReportWords } from "./words";

interface LandingProps {
    currentKey: string;
    onBuild: (definition: Definition) => void;
    onNew: () => void;
    words: ReportWords;
}

/** The first visit: the report table it will fill, and the templates that fill it. */
export function Landing({ currentKey, onBuild, onNew, words }: LandingProps) {
    const { copy } = words;
    return (
        <div className="flex flex-1 flex-col gap-8">
            <section className="border-border rounded-app-lg min-w-0 overflow-hidden border">
                <Empty
                    action={
                        <Button onClick={onNew} size="sm">
                            <Glyph icon={Add01Icon} size={16} />
                            {copy.empty.newReport}
                        </Button>
                    }
                    body={copy.empty.body}
                    columns={[{ bar: "w-32", lead: true }, { bar: "w-20" }, { bar: "w-16" }]}
                    head={[copy.library.columns.report, copy.library.columns.rows, copy.library.columns.columns]}
                    kind="list"
                    title={copy.empty.title}
                />
            </section>
            <TemplateList
                onBuild={onBuild}
                templates={templatesOf(currentKey, words)}
                title={copy.library.templates.value}
            />
        </div>
    );
}

interface NoDataProps {
    body: string;
    columns: readonly string[];
    corner: string;
    onClear: () => void;
    words: ReportWords;
}

/** The report's own table outline, with the filters that emptied it one press from gone. */
export function NoData({ body, columns, corner, onClear, words }: NoDataProps) {
    const { noData } = words.copy;
    return (
        <div className="min-w-0 overflow-x-auto">
            <Empty
                action={
                    <Button onClick={onClear} size="sm" variant="outline">
                        <Glyph icon={Cancel01Icon} size={16} />
                        {noData.clear}
                    </Button>
                }
                body={body}
                columns={[
                    { bar: "w-24", lead: true },
                    ...columns.map((_, index) => ({
                        align: "end" as const,
                        bar: index % 2 === 0 ? "w-16" : "w-20",
                    })),
                ]}
                head={[corner, ...columns]}
                kind="list"
                title={noData.title}
            />
        </div>
    );
}
