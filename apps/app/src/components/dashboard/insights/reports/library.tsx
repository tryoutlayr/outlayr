import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowUpDownIcon from "@hugeicons/core-free-icons/ArrowUpDownIcon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { isoDay } from "@outlayr/money/ledger-zone";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Table } from "panelui-web/table";
import { useDeferredValue, useState } from "react";
import type { ReactNode } from "react";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Empty } from "@/components/dashboard/home/empty";
import { MenuContent } from "@/components/ui/menu-content";
import type { Ledger } from "@/lib/dashboard-series-ledger";

import type { SharedLink } from "./links";
import type { Definition } from "./model";
import { RowMenu } from "./saved";
import type { ReportActions } from "./saved";
import type { SavedReport } from "./store";
import { TemplateList, templatesOf } from "./templates";
import { dimensionIcon } from "./toolbar";
import type { ReportWords } from "./words";

const HEAD = "text-muted-foreground bg-app-fill h-10 px-3 text-app-caption font-medium first:ps-4 last:pe-4";
const CELL = "h-12 px-3 py-0 text-app-body first:ps-4 last:pe-4";
const WIDE = "max-md:hidden";
const CHIP =
    "border-input bg-background hover:bg-accent data-[popup-open]:bg-muted data-[popup-open]:border-app-strong h-9 gap-2 rounded-app-sm px-3 text-app-label font-medium whitespace-nowrap shadow-xs";
const SHARING = ["all", "shared", "private"] as const;
const SORTS = ["opened", "name"] as const;

type Sharing = (typeof SHARING)[number];
type Sort = (typeof SORTS)[number];

const EMPTY_COLUMNS = [
    { bar: "w-32", lead: true },
    { bar: "w-16", className: WIDE },
    { bar: "w-14", className: WIDE },
    { bar: "w-16", className: WIDE },
    { bar: "w-16", className: WIDE },
] as const;

interface LibraryProps {
    actions: ReportActions;
    /** The month the template ranges are built from. */
    currentKey: string;
    links: readonly SharedLink[];
    /** False until the links arrive, so visibility is not reported as private too early. */
    linksKnown: boolean;
    ledger: Pick<Ledger, "today" | "offsetAt">;
    newReport: ReactNode;
    /** Turns off the links whose reports are not saved in this browser. */
    onForget: (reportIds: readonly string[]) => void;
    onTemplate: (definition: Definition) => void;
    reports: readonly SavedReport[];
    words: ReportWords;
}

export function Library({
    actions,
    currentKey,
    links,
    linksKnown,
    ledger,
    newReport,
    onForget,
    onTemplate,
    reports,
    words,
}: LibraryProps) {
    const { copy, fmt } = words;
    const [query, setQuery] = useState("");
    const [sharing, setSharing] = useState<Sharing>("all");
    const [sort, setSort] = useState<Sort>("opened");
    const shared = new Set(links.map((link) => link.reportId));
    const elsewhere = links.filter((link) => !reports.some((report) => report.id === link.reportId));
    const sharingNames = {
        all: copy.library.sharing.all,
        private: copy.library.sharing.private,
        shared: copy.library.sharing.filter,
    };
    const sortNames = {
        name: copy.library.sort.name,
        opened: copy.library.sort.opened,
    };
    const needle = useDeferredValue(query.trim().toLocaleLowerCase());
    const shown = reports
        .filter((report) => report.name.toLocaleLowerCase().includes(needle))
        .filter((report) => sharing === "all" || shared.has(report.id) === (sharing === "shared"))
        .toSorted(sort === "name" ? (a, b) => a.name.localeCompare(b.name) : (a, b) => b.openedAt - a.openedAt);
    const opened = (at: number) => {
        const day = isoDay(at, ledger.offsetAt(at));
        return day === ledger.today ? copy.library.today.value : fmt.date(day);
    };
    const visibility = (report: SavedReport) =>
        shared.has(report.id) ? copy.library.sharing.linkOn : copy.library.sharing.private;
    const templates = templatesOf(currentKey, words);
    const counted = shown.length;
    const heads = [
        copy.library.columns.report,
        copy.library.columns.rows,
        copy.library.columns.columns,
        copy.library.columns.visibility,
        copy.library.columns.opened,
    ];
    let emptyBody: ReactNode = copy.empty.body;
    let emptyTitle: ReactNode = copy.empty.title;
    if (reports.length > 0) {
        emptyBody = needle === "" ? copy.library.sharing.none : copy.library.noMatch;
        emptyTitle = copy.noData.title;
    }
    const emptyAction =
        reports.length === 0 ? (
            newReport
        ) : (
            <Button
                onClick={() => {
                    setQuery("");
                    setSharing("all");
                }}
                size="sm"
                variant="outline"
            >
                {copy.noData.clear}
            </Button>
        );
    return (
        <div className="app-rise-in flex flex-1 flex-col gap-8">
            <h2 className="text-app-heading font-semibold">{copy.saved.menu}</h2>
            <div className="flex flex-col gap-3">
                <div className="flex flex-wrap items-center gap-2">
                    <label className="focus-within:ring-ring border-input bg-background text-muted-foreground text-app-label rounded-app-sm flex h-9 min-w-0 flex-1 basis-48 items-center gap-2 border px-2.5 focus-within:ring-2">
                        <Glyph icon={Search01Icon} size={16} />
                        <input
                            aria-label={copy.library.search.value}
                            className="text-foreground placeholder:text-muted-foreground min-w-0 flex-1 bg-transparent outline-none"
                            onChange={(event) => setQuery(event.target.value)}
                            placeholder={copy.library.search.value}
                            value={query}
                        />
                    </label>
                    <Menu>
                        <Menu.Trigger disabled={!linksKnown} render={<Button className={CHIP} variant="outline" />}>
                            <Glyph className="text-muted-foreground" icon={Link01Icon} size={14} />
                            {sharingNames[sharing]}
                            <Glyph className="text-muted-foreground" icon={ArrowDown01Icon} size={14} />
                        </Menu.Trigger>
                        <MenuContent align="start" className="w-60" sideOffset={6}>
                            <Menu.RadioGroup
                                onValueChange={(next) => setSharing(SHARING.find((each) => each === next) ?? "all")}
                                value={sharing}
                            >
                                {SHARING.map((each) => (
                                    <Menu.RadioItem
                                        className="data-[checked]:bg-muted [&_svg]:text-app-tint"
                                        closeOnClick
                                        key={each}
                                        value={each}
                                    >
                                        {sharingNames[each]}
                                    </Menu.RadioItem>
                                ))}
                            </Menu.RadioGroup>
                        </MenuContent>
                    </Menu>
                    <Menu>
                        <Menu.Trigger render={<Button className={`${CHIP} ms-auto`} variant="outline" />}>
                            <Glyph className="text-muted-foreground" icon={ArrowUpDownIcon} size={14} />
                            {sortNames[sort]}
                            <Glyph className="text-muted-foreground" icon={ArrowDown01Icon} size={14} />
                        </Menu.Trigger>
                        <MenuContent align="end" className="w-56" sideOffset={6}>
                            <div className="text-muted-foreground text-app-caption px-2 pt-1.5 pb-0.5 font-medium">
                                {copy.library.sort.label}
                            </div>
                            <Menu.RadioGroup
                                onValueChange={(next) => setSort(SORTS.find((each) => each === next) ?? "opened")}
                                value={sort}
                            >
                                {SORTS.map((each) => (
                                    <Menu.RadioItem
                                        className="data-[checked]:bg-muted [&_svg]:text-app-tint"
                                        closeOnClick
                                        key={each}
                                        value={each}
                                    >
                                        {sortNames[each]}
                                    </Menu.RadioItem>
                                ))}
                            </Menu.RadioGroup>
                        </MenuContent>
                    </Menu>
                </div>
                <section className="border-border rounded-app-lg min-w-0 overflow-hidden border">
                    {reports.length === 0 || shown.length === 0 ? (
                        <div className="min-w-0 overflow-x-auto">
                            <Empty
                                action={emptyAction}
                                body={emptyBody}
                                columns={EMPTY_COLUMNS}
                                head={heads}
                                kind="list"
                                title={emptyTitle}
                            />
                        </div>
                    ) : (
                        <Table containerClassName="overflow-x-auto" maxHeight="none">
                            <Table.Header>
                                <Table.Row>
                                    <Table.Head className={HEAD}>{copy.library.columns.report}</Table.Head>
                                    <Table.Head className={`${HEAD} ${WIDE}`}>{copy.library.columns.rows}</Table.Head>
                                    <Table.Head className={`${HEAD} ${WIDE}`}>
                                        {copy.library.columns.columns}
                                    </Table.Head>
                                    <Table.Head className={`${HEAD} ${WIDE}`}>
                                        {copy.library.columns.visibility}
                                    </Table.Head>
                                    <Table.Head className={`${HEAD} ${WIDE}`}>{copy.library.columns.opened}</Table.Head>
                                    <Table.Head className={`${HEAD} w-14`}>
                                        <span className="sr-only">{copy.rowMenu.open}</span>
                                    </Table.Head>
                                </Table.Row>
                            </Table.Header>
                            <Table.Body>
                                {shown.map((report) => (
                                    <Table.Row
                                        className="hover:bg-app-hover has-[[data-popup-open]]:bg-app-hover"
                                        key={report.id}
                                    >
                                        <Table.Cell className={`${CELL} py-2`}>
                                            <button
                                                className="focus-visible:ring-ring rounded-app-xs flex w-full min-w-0 items-center gap-2.5 text-start font-medium outline-none hover:underline focus-visible:ring-2"
                                                onClick={() => actions.open(report.id)}
                                                type="button"
                                            >
                                                <span className="bg-app-fill text-muted-foreground rounded-app-sm grid size-6.5 shrink-0 place-items-center">
                                                    <Glyph icon={dimensionIcon(report.definition.rows)} size={14} />
                                                </span>
                                                <span className="min-w-0">
                                                    <span className="block wrap-anywhere whitespace-normal">
                                                        {report.name}
                                                    </span>
                                                    <span className="text-muted-foreground text-app-caption mt-0.5 block font-normal wrap-anywhere whitespace-normal md:hidden">
                                                        {words.rowsBy(report.definition)}
                                                        {" · "}
                                                        {linksKnown ? visibility(report) : copy.library.loading}
                                                        {" · "}
                                                        <span className="dash-figure">{opened(report.openedAt)}</span>
                                                    </span>
                                                </span>
                                            </button>
                                        </Table.Cell>
                                        <Table.Cell className={`${CELL} ${WIDE} text-muted-foreground`}>
                                            {copy.dimensions[report.definition.rows]}
                                        </Table.Cell>
                                        <Table.Cell className={`${CELL} ${WIDE} text-muted-foreground`}>
                                            {copy.groupings[report.definition.columns].name}
                                        </Table.Cell>
                                        <Table.Cell className={`${CELL} ${WIDE} text-muted-foreground`}>
                                            {linksKnown ? (
                                                visibility(report)
                                            ) : (
                                                <span aria-hidden className="bg-app-fill block h-2 w-12 rounded-full" />
                                            )}
                                        </Table.Cell>
                                        <Table.Cell className={`${CELL} ${WIDE} dash-figure text-muted-foreground`}>
                                            {opened(report.openedAt)}
                                        </Table.Cell>
                                        <Table.Cell align="end" className={CELL}>
                                            <RowMenu actions={actions} report={report} words={words} />
                                        </Table.Cell>
                                    </Table.Row>
                                ))}
                            </Table.Body>
                        </Table>
                    )}
                    <div className="border-border text-muted-foreground text-app-caption dash-figure flex min-h-10 items-center border-t px-4">
                        {counted === 1 ? copy.library.countOne : copy.library.count({ count: String(counted) })}
                    </div>
                </section>
                {elsewhere.length === 0 ? null : (
                    <p className="text-muted-foreground text-app-label flex flex-wrap items-center gap-x-2">
                        {elsewhere.length === 1
                            ? copy.library.sharing.elsewhereOne
                            : copy.library.sharing.elsewhere({ count: String(elsewhere.length) })}
                        <button
                            className="text-foreground focus-visible:ring-ring rounded-app-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-2"
                            onClick={() => onForget(elsewhere.map((link) => link.reportId))}
                            type="button"
                        >
                            {elsewhere.length === 1 ? copy.library.sharing.turnOffOne : copy.library.sharing.turnOff}
                        </button>
                    </p>
                )}
            </div>
            <TemplateList onBuild={onTemplate} templates={templates} title={copy.library.templates.value} />
        </div>
    );
}
