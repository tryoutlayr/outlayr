import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Bookmark02Icon from "@hugeicons/core-free-icons/Bookmark02Icon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Edit02Icon from "@hugeicons/core-free-icons/Edit02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useIntlayer, useLocale } from "react-intlayer";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuGroup,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

import { TABS } from "./options";
import type { Tab } from "./options";
import type { SavedView } from "./saved-views";

export type ViewAction = "delete" | "duplicate" | "left" | "rename";

const COMPACT_TABS: readonly Tab[] = ["all", "expenses", "income"];
const MORE_TABS: readonly Tab[] = ["transfers", "review", "uncategorized"];

const COUNT = "text-app-caption text-muted-foreground font-mono font-normal tabular-nums";
const TRIGGER =
    "text-app-label text-app-muted data-active:text-app-ink hover:text-app-ink h-10 flex-none gap-1.5 rounded-none border-0 bg-transparent px-0 font-medium shadow-none xl:h-full";
const VIEWS_TRIGGER =
    "text-app-label text-app-muted hover:bg-app-hover hover:text-app-ink data-popup-open:bg-app-hover data-popup-open:text-app-ink rounded-app-sm inline-flex h-9 max-w-40 shrink-0 items-center gap-1 border-0 bg-transparent px-1.5 font-medium outline-none focus-visible:ring-2 focus-visible:ring-app-tint";
const VIEWS_ROW =
    "group/dropdown-menu-item data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-label relative flex min-h-8.5 cursor-default items-center gap-3 px-2 py-1.5 outline-hidden select-none";

interface ViewTabsProps {
    counts: Record<Tab, number>;
    onAddView: () => void;
    onTab: (tab: Tab) => void;
    onView: (view: SavedView) => void;
    onViewAction: (view: SavedView, action: ViewAction) => void;
    tab: Tab;
    view: SavedView | null;
    viewCounts: ReadonlyMap<string, number>;
    views: readonly SavedView[];
}

export function useTabNames() {
    const { tabs } = useIntlayer("dashboard-ledger");
    return {
        all: tabs.all.value,
        expenses: tabs.expenses.value,
        income: tabs.income.value,
        review: tabs.review.value,
        transfers: tabs.transfers.value,
        uncategorized: tabs.uncategorized.value,
    } satisfies Record<Tab, string>;
}

function ViewsDropdown({
    compact,
    counts,
    onAddView,
    onTab,
    onView,
    onViewAction,
    tab,
    view,
    viewCounts,
    views,
}: ViewTabsProps & { compact: boolean }) {
    const { views: copy } = useIntlayer("dashboard-ledger");
    const names = useTabNames();
    const { locale } = useLocale();
    const count = (value: number) => value.toLocaleString(locale);
    const at = view === null ? -1 : views.findIndex((each) => each.id === view.id);
    const hiddenTab = compact && view === null && MORE_TABS.includes(tab) ? tab : null;
    const labelOf = () => {
        if (view) {
            return view.name;
        }
        if (hiddenTab) {
            return names[hiddenTab];
        }
        return copy.label.value;
    };
    const label = labelOf();
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        className={cn(VIEWS_TRIGGER, (view !== null || hiddenTab !== null) && "text-app-ink")}
                        size="default"
                        variant="ghost"
                    />
                }
            >
                <span className="truncate">{label}</span>
                <HugeiconsIcon
                    aria-hidden
                    className="text-muted-foreground shrink-0"
                    icon={ArrowDown01Icon}
                    size={13}
                    strokeWidth={2}
                />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="max-h-[min(32rem,var(--available-height))] w-64" sideOffset={6}>
                {compact ? (
                    <>
                        {MORE_TABS.map((each) => (
                            <DropdownMenuItem className={VIEWS_ROW} key={each} onClick={() => onTab(each)}>
                                {view === null && tab === each ? (
                                    <HugeiconsIcon className="text-app-tint" icon={Tick02Icon} strokeWidth={2} />
                                ) : (
                                    <span className="size-4 shrink-0" />
                                )}
                                <span className="truncate">{names[each]}</span>
                                {counts[each] > 0 ? (
                                    <span className={cn(COUNT, "ms-auto")}>{count(counts[each])}</span>
                                ) : null}
                            </DropdownMenuItem>
                        ))}
                        <DropdownMenuSeparator />
                    </>
                ) : null}
                <DropdownMenuItem className={VIEWS_ROW} onClick={onAddView}>
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                    {copy.save}
                </DropdownMenuItem>
                {views.length === 0 ? null : <DropdownMenuSeparator />}
                {views.map((each) => (
                    <DropdownMenuItem className={VIEWS_ROW} key={each.id} onClick={() => onView(each)}>
                        {view?.id === each.id ? (
                            <HugeiconsIcon className="text-app-tint" icon={Tick02Icon} strokeWidth={2} />
                        ) : (
                            <HugeiconsIcon className="text-muted-foreground" icon={Bookmark02Icon} strokeWidth={2} />
                        )}
                        <span className="truncate">{each.name}</span>
                        <span className="text-muted-foreground text-app-caption ms-auto font-mono tabular-nums">
                            {count(viewCounts.get(each.id) ?? 0)}
                        </span>
                    </DropdownMenuItem>
                ))}
                {view === null ? null : (
                    <DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuLabel className="truncate">{copy.menu({ name: view.name })}</DropdownMenuLabel>
                        <DropdownMenuItem className={VIEWS_ROW} onClick={() => onViewAction(view, "rename")}>
                            <HugeiconsIcon icon={Edit02Icon} strokeWidth={2} />
                            {copy.rename}
                        </DropdownMenuItem>
                        <DropdownMenuItem className={VIEWS_ROW} onClick={() => onViewAction(view, "duplicate")}>
                            <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
                            {copy.duplicate}
                        </DropdownMenuItem>
                        {at > 0 ? (
                            <DropdownMenuItem className={VIEWS_ROW} onClick={() => onViewAction(view, "left")}>
                                <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
                                {copy.moveLeft}
                            </DropdownMenuItem>
                        ) : null}
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                            className={VIEWS_ROW}
                            onClick={() => onViewAction(view, "delete")}
                            variant="destructive"
                        >
                            <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
                            {copy.delete}
                        </DropdownMenuItem>
                    </DropdownMenuGroup>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function TabCount({ value }: { value: number }) {
    const { locale } = useLocale();
    if (value <= 0) {
        return null;
    }
    return <span className={COUNT}>{value.toLocaleString(locale)}</span>;
}

export function ViewTabs({
    counts,
    onAddView,
    onTab,
    onView,
    onViewAction,
    tab,
    view,
    viewCounts,
    views,
}: ViewTabsProps) {
    const { page, views: copy } = useIntlayer("dashboard-ledger");
    const names = useTabNames();
    const select = (value: string) => {
        const builtIn = TABS.find((each) => each === value);
        if (builtIn) {
            onTab(builtIn);
        }
    };
    return (
        <div className="flex min-w-0 items-center gap-2 md:flex-1 xl:h-full xl:gap-3">
            <div className="hidden min-w-0 flex-1 items-center gap-3 md:flex xl:h-full xl:gap-2 xl:max-[90rem]:hidden">
                <Tabs
                    className="h-10 min-w-0 flex-1 gap-0 xl:h-full"
                    onValueChange={select}
                    value={view === null ? tab : ""}
                >
                    <TabsList
                        aria-label={page.title.value}
                        className="mx-0 h-10 w-full max-w-full [scrollbar-width:none] flex-nowrap justify-start gap-2 overflow-x-auto rounded-none bg-transparent p-0 shadow-none xl:h-full xl:gap-2 [&::-webkit-scrollbar]:hidden"
                        indicatorClassName="bg-app-tint"
                        underline="flush"
                        variant="line"
                    >
                        {TABS.map((each) => (
                            <TabsTrigger className={TRIGGER} key={each} value={each}>
                                {names[each]}
                                <TabCount value={counts[each]} />
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
                <span aria-hidden className="bg-border h-4 w-px shrink-0" />
                <ViewsDropdown
                    compact={false}
                    counts={counts}
                    onAddView={onAddView}
                    onTab={onTab}
                    onView={onView}
                    onViewAction={onViewAction}
                    tab={tab}
                    view={view}
                    viewCounts={viewCounts}
                    views={views}
                />
                <Button
                    aria-label={copy.save.value}
                    className="text-muted-foreground hover:text-app-ink size-8 shrink-0 px-0"
                    onClick={onAddView}
                    size="icon-sm"
                    type="button"
                    variant="ghost"
                >
                    <HugeiconsIcon aria-hidden icon={Add01Icon} size={15} strokeWidth={2} />
                </Button>
            </div>
            {/* Phones and the narrow desk (xl up to 1440) both lack room for every tab at full size. */}
            <div className="flex min-w-0 flex-1 items-center gap-2 md:hidden xl:h-full xl:max-[90rem]:flex">
                <Tabs
                    className="h-10 min-w-0 flex-1 gap-0 xl:h-full"
                    onValueChange={select}
                    value={view === null && COMPACT_TABS.includes(tab) ? tab : ""}
                >
                    <TabsList
                        aria-label={page.title.value}
                        className="h-10 w-full justify-start gap-4 overflow-visible rounded-none bg-transparent p-0 shadow-none xl:h-full"
                        indicatorClassName="bg-app-tint"
                        underline="flush"
                        variant="line"
                    >
                        {COMPACT_TABS.map((each) => (
                            <TabsTrigger className={TRIGGER} key={each} value={each}>
                                {names[each]}
                                <TabCount value={counts[each]} />
                            </TabsTrigger>
                        ))}
                    </TabsList>
                </Tabs>
                <ViewsDropdown
                    compact
                    counts={counts}
                    onAddView={onAddView}
                    onTab={onTab}
                    onView={onView}
                    onViewAction={onViewAction}
                    tab={tab}
                    view={view}
                    viewCounts={viewCounts}
                    views={views}
                />
            </div>
        </div>
    );
}
