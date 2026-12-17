import ArrowUpDownIcon from "@hugeicons/core-free-icons/ArrowUpDownIcon";
import { isoDay } from "@outlayr/money/ledger-zone";
import { useState } from "react";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Ledger } from "@/lib/dashboard-series-ledger";

import { stepStyle } from "../parts";
import { Headline } from "../shell/headline";
import type { SharedLink } from "./links";
import type { Definition } from "./model";
import { spanOf } from "./model";
import { RowMenu } from "./saved";
import type { ReportActions } from "./saved";
import type { SavedReport } from "./store";
import { TemplateList, templatesOf } from "./templates";
import type { ReportWords } from "./words";

const SORTS = ["opened", "name"] as const;

type Sort = (typeof SORTS)[number];

const SORT_TRIGGER =
    "text-app-body text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover h-8 w-fit max-w-[65%] shrink-0 gap-1.5 rounded-app-xs border-0 bg-transparent px-2 py-0 font-normal shadow-none focus-visible:ring-2 focus-visible:ring-ring/40 data-[size=default]:h-8";

interface LibraryProps {
    actions: ReportActions;
    /** The month the template ranges are built from. */
    currentKey: string;
    links: readonly SharedLink[];
    ledger: Pick<Ledger, "offsetAt" | "today">;
    newReport: ReactNode;
    /** Turns off the links whose reports are not saved in this browser. */
    onForget: (reportIds: readonly string[]) => void;
    onTemplate: (definition: Definition) => void;
    reports: readonly SavedReport[];
    words: ReportWords;
}

function EmptyLibrary({ action, body, title }: { action: ReactNode; body: ReactNode; title: ReactNode }) {
    return (
        <div className="border-app-rule relative my-6 border-y">
            <div aria-hidden className="grid gap-3 py-7 opacity-50">
                {Array.from({ length: 4 }, (_, index) => (
                    <div className="border-app-rule rounded-app-sm h-11 border" key={index} />
                ))}
            </div>
            <div
                className="absolute inset-0 grid content-center justify-items-center gap-2 px-4 text-center"
                style={{
                    background:
                        "linear-gradient(transparent, var(--color-app-bg) 28%, var(--color-app-bg) 72%, transparent)",
                }}
            >
                <h3 className="text-app-title font-semibold">{title}</h3>
                <div className="text-muted-foreground text-app-label max-w-80">{body}</div>
                {action}
            </div>
        </div>
    );
}

export function Library({
    actions,
    currentKey,
    links,
    ledger,
    newReport,
    onForget,
    onTemplate,
    reports,
    words,
}: LibraryProps) {
    const { copy, fmt } = words;
    const [sort, setSort] = useState<Sort>("opened");
    const elsewhere = links.filter((link) => !reports.some((report) => report.id === link.reportId));
    const sortNames = {
        name: copy.library.sort.name,
        opened: copy.library.sort.opened,
    };
    const shown = reports.toSorted(
        sort === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.openedAt - a.openedAt
    );
    const opened = (at: number) => {
        const day = isoDay(at, ledger.offsetAt(at));
        return day === ledger.today ? copy.library.today.value : fmt.date(day);
    };
    const templates = templatesOf(currentKey, words);
    return (
        <div className="flex min-w-0 flex-1 flex-col gap-8">
            <div className="flex min-w-0 flex-col gap-3 pt-5 pb-2 max-md:pt-6 md:flex-row md:items-start md:justify-between md:gap-x-4">
                <Headline
                    className="min-w-0 flex-1 pt-0 pb-0 max-md:pt-0 max-md:pb-0"
                    support={copy.library.subtitle}
                    title={copy.library.title}
                />
                {reports.length === 0 ? null : <div className="shrink-0 self-start">{newReport}</div>}
            </div>
            <section aria-label={copy.library.title.value} className="flex min-w-0 flex-col">
                <div className="flex min-h-[54px] items-center justify-between gap-3">
                    <h3 className="text-app-title min-w-0 flex-1 font-semibold whitespace-nowrap">{copy.saved.menu}</h3>
                    {reports.length === 0 ? null : (
                        <Select
                            items={SORTS.map((value) => ({ label: sortNames[value].value, value }))}
                            onValueChange={(next) => {
                                const picked = SORTS.find((each) => each === next);
                                if (picked) {
                                    setSort(picked);
                                }
                            }}
                            value={sort}
                        >
                            <SelectTrigger aria-label={copy.library.sort.label.value} className={SORT_TRIGGER}>
                                <span className="flex items-center gap-1.5">
                                    <Glyph className="text-muted-foreground" icon={ArrowUpDownIcon} size={14} />
                                    <SelectValue placeholder={sortNames[sort].value}>{sortNames[sort]}</SelectValue>
                                </span>
                            </SelectTrigger>
                            <SelectContent align="end">
                                {SORTS.map((each) => (
                                    <SelectItem key={each} value={each}>
                                        {sortNames[each]}
                                    </SelectItem>
                                ))}
                            </SelectContent>
                        </Select>
                    )}
                </div>
                {reports.length === 0 ? (
                    <EmptyLibrary action={newReport} body={copy.empty.body} title={copy.empty.title} />
                ) : (
                    <ul className="m-0 list-none p-0">
                        {shown.map((report, index) => {
                            const kind = copy.dimensions[report.definition.rows];
                            const range = words.rangeName(spanOf(report.definition.range, currentKey));
                            return (
                                <li
                                    className="border-app-rule hover:bg-app-hover flex min-h-[58px] items-center gap-2 border-t py-2 transition-colors"
                                    data-report="row"
                                    key={report.id}
                                    style={stepStyle(index)}
                                >
                                    <Button
                                        className="h-auto min-h-11 min-w-0 flex-1 justify-start gap-0 rounded-none px-0 py-0 text-left font-normal whitespace-normal hover:bg-transparent"
                                        onClick={() => actions.open(report.id)}
                                        type="button"
                                        variant="ghost"
                                    >
                                        <span className="min-w-0">
                                            <span className="text-app-body text-app-ink block font-medium wrap-anywhere">
                                                {report.name}
                                            </span>
                                            <span className="text-muted-foreground text-app-label mt-0.5 flex flex-wrap items-center gap-x-1.5 wrap-anywhere">
                                                <span>{kind}</span>
                                                <span aria-hidden>·</span>
                                                <span>{range}</span>
                                                <span aria-hidden>·</span>
                                                <span>
                                                    {copy.library.sort.opened}{" "}
                                                    <span className="dash-figure">{opened(report.openedAt)}</span>
                                                </span>
                                            </span>
                                        </span>
                                    </Button>
                                    <RowMenu actions={actions} report={report} words={words} />
                                </li>
                            );
                        })}
                    </ul>
                )}
                {elsewhere.length === 0 ? null : (
                    <p className="text-muted-foreground text-app-label flex flex-wrap items-center gap-x-2 py-3">
                        {elsewhere.length === 1
                            ? copy.library.sharing.elsewhereOne
                            : copy.library.sharing.elsewhere({ count: String(elsewhere.length) })}
                        <Button
                            className="text-app-label h-auto px-0 py-0 font-medium underline underline-offset-4"
                            onClick={() => onForget(elsewhere.map((link) => link.reportId))}
                            size="sm"
                            type="button"
                            variant="ghost"
                        >
                            {elsewhere.length === 1 ? copy.library.sharing.turnOffOne : copy.library.sharing.turnOff}
                        </Button>
                    </p>
                )}
            </section>
            <TemplateList onBuild={onTemplate} templates={templates} words={words} />
        </div>
    );
}
