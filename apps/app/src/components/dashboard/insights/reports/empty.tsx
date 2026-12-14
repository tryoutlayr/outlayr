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

/** The first visit: the report it will fill, and the templates that fill it. */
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
    onClear: () => void;
    words: ReportWords;
}

/** The report's empty state, with the filters that emptied it one press from gone. */
export function NoData({ body, onClear, words }: NoDataProps) {
    const { noData } = words.copy;
    return (
        <Empty
            action={
                <Button onClick={onClear} size="sm" variant="outline">
                    <Glyph icon={Cancel01Icon} size={16} />
                    {noData.clear}
                </Button>
            }
            body={body}
            kind="list"
            title={noData.title}
        />
    );
}
