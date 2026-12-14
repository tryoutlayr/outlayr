import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import Bookmark02Icon from "@hugeicons/core-free-icons/Bookmark02Icon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Edit02Icon from "@hugeicons/core-free-icons/Edit02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { Tabs } from "panelui-web/tabs";
import { useIntlayer, useLocale } from "react-intlayer";

import { MenuContent } from "@/components/ui/menu-content";

import { TABS } from "./options";
import type { Tab } from "./options";
import type { SavedView } from "./saved-views";

export type ViewAction = "delete" | "duplicate" | "left" | "rename";

const COUNT = "font-mono text-app-caption tabular-nums text-muted-foreground group-data-active/view:text-app-ink";
const TRIGGER = "group/view h-9 gap-2 px-0 text-app-label font-medium [&:not([data-active])]:text-muted-foreground";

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
    const { views: copy } = useIntlayer("dashboard-ledger");
    const names = useTabNames();
    const { locale } = useLocale();
    const count = (value: number) => value.toLocaleString(locale);
    const at = view === null ? -1 : views.findIndex((each) => each.id === view.id);
    return (
        <div className="flex min-w-0 items-end gap-4 border-b pb-px @5xl:gap-6">
            <div className="min-w-0 @xl:hidden">
                <Menu>
                    <Menu.Trigger render={<Button className="h-9 max-w-full px-0" size="sm" variant="ghost" />}>
                        <span className="text-app-label truncate font-medium">{names[tab]}</span>
                        <span className="text-muted-foreground text-app-caption font-mono tabular-nums">
                            {count(counts[tab])}
                        </span>
                        <HugeiconsIcon icon={ArrowDown01Icon} strokeWidth={2} />
                    </Menu.Trigger>
                    <MenuContent align="start" className="w-60">
                        {TABS.map((each) => (
                            <Menu.Item key={each} onClick={() => onTab(each)}>
                                {names[each]} <span className={`${COUNT} ms-auto`}>{count(counts[each])}</span>
                            </Menu.Item>
                        ))}
                    </MenuContent>
                </Menu>
            </div>
            <Tabs
                className="hidden min-w-0 flex-1 self-end @xl:flex"
                onValueChange={(value: string) => {
                    const builtIn = TABS.find((each) => each === value);
                    if (builtIn) {
                        onTab(builtIn);
                    }
                }}
                value={view === null ? tab : ""}
                variant="underline"
            >
                <Tabs.List className="w-full max-w-full [scrollbar-width:none] flex-nowrap gap-4 overflow-x-auto border-b-0! pe-1 shadow-none! @5xl:gap-6 [&::-webkit-scrollbar]:hidden">
                    {TABS.map((each) => (
                        <Tabs.Trigger className={TRIGGER} key={each} value={each}>
                            {names[each]}
                            <span className={COUNT}>{count(counts[each])}</span>
                        </Tabs.Trigger>
                    ))}
                </Tabs.List>
            </Tabs>
            <Menu>
                <Menu.Trigger
                    render={
                        <Button
                            className="text-app-label h-9 max-w-40 shrink-0 gap-2 px-0 font-medium"
                            size="sm"
                            variant="ghost"
                        />
                    }
                >
                    <HugeiconsIcon icon={Bookmark02Icon} size={15} strokeWidth={2} />
                    <span className={`truncate ${view === null ? "" : "text-app-ink"}`}>
                        {view?.name ?? copy.label}
                    </span>
                    {view === null ? null : (
                        <span className="text-muted-foreground text-app-caption font-mono tabular-nums">
                            {count(viewCounts.get(view.id) ?? 0)}
                        </span>
                    )}
                </Menu.Trigger>
                <MenuContent
                    align="end"
                    className="max-h-[min(32rem,var(--available-height))] w-64 overflow-y-auto"
                    sideOffset={6}
                >
                    <Menu.Item onClick={() => onAddView()}>
                        <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                        {copy.save}
                    </Menu.Item>
                    {views.length === 0 ? null : <Menu.Separator />}
                    {views.map((each) => (
                        <Menu.Item key={each.id} onClick={() => onView(each)}>
                            {view?.id === each.id ? (
                                <HugeiconsIcon icon={Tick02Icon} strokeWidth={2} />
                            ) : (
                                <HugeiconsIcon
                                    className="text-muted-foreground"
                                    icon={Bookmark02Icon}
                                    strokeWidth={2}
                                />
                            )}
                            <span className="truncate">{each.name}</span>
                            <span className={`${COUNT} ms-auto`}>{count(viewCounts.get(each.id) ?? 0)}</span>
                        </Menu.Item>
                    ))}
                    {view === null ? null : (
                        <Menu.Group>
                            <Menu.Separator />
                            <Menu.GroupLabel className="truncate">{copy.menu({ name: view.name })}</Menu.GroupLabel>
                            <Menu.Item onClick={() => onViewAction(view, "rename")}>
                                <HugeiconsIcon icon={Edit02Icon} strokeWidth={2} />
                                {copy.rename}
                            </Menu.Item>
                            <Menu.Item onClick={() => onViewAction(view, "duplicate")}>
                                <HugeiconsIcon icon={Copy01Icon} strokeWidth={2} />
                                {copy.duplicate}
                            </Menu.Item>
                            {at > 0 ? (
                                <Menu.Item onClick={() => onViewAction(view, "left")}>
                                    <HugeiconsIcon icon={ArrowLeft01Icon} strokeWidth={2} />
                                    {copy.moveLeft}
                                </Menu.Item>
                            ) : null}
                            <Menu.Separator />
                            <Menu.Item onClick={() => onViewAction(view, "delete")} variant="destructive">
                                <HugeiconsIcon icon={Delete02Icon} strokeWidth={2} />
                                {copy.delete}
                            </Menu.Item>
                        </Menu.Group>
                    )}
                </MenuContent>
            </Menu>
        </div>
    );
}
