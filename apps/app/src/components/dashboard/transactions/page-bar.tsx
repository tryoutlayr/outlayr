import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import Upload01Icon from "@hugeicons/core-free-icons/Upload01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { PeriodLink } from "@/components/dashboard/shell/period-link";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { flowInside } from "@/components/ui/flow-motion";
import { Kbd } from "@/components/ui/kbd";

import { useDateFormat } from "../home/format";
import { AccountRow } from "./filter-row";
import type { Tab } from "./options";
import { usePeriodScope } from "./period-chip";
import type { SavedView } from "./saved-views";
import type { PageSearch, SearchPatch } from "./search";
import { ViewTabs } from "./view-tabs";
import type { ViewAction } from "./view-tabs";
import { VoiceSheet } from "./voice-sheet-lazy";

interface TransactionsHeaderProps {
    counts: Record<Tab, number>;
    onAdd: () => void;
    onAddView: () => void;
    onExport: () => void;
    onMarkAll?: (() => void) | null;
    onTab: (tab: Tab) => void;
    onView: (view: SavedView) => void;
    onViewAction: (view: SavedView, action: ViewAction) => void;
    reviewing: boolean;
    search: PageSearch;
    setSearch: (patch: SearchPatch) => void;
    setup: boolean;
    tab: Tab;
    toolbar: ReactNode;
    transfers: boolean;
    view: SavedView | null;
    viewCounts: ReadonlyMap<string, number>;
    views: readonly SavedView[];
}

export function TransactionsHeader({
    counts,
    onAdd,
    onAddView,
    onExport,
    onMarkAll,
    onTab,
    onView,
    onViewAction,
    reviewing,
    search,
    setSearch,
    setup,
    tab,
    toolbar,
    transfers,
    view,
    viewCounts,
    views,
}: TransactionsHeaderProps) {
    const { page, filters, review } = useIntlayer("dashboard-ledger");
    const { detail } = useIntlayer("dashboard-transactions");
    const { add, filters: periodCopy } = useIntlayer("dashboard");
    const voice = useIntlayer("dashboard-voice");
    const date = useDateFormat();
    const { scoped, label, choice } = usePeriodScope(search, setSearch);
    const [speaking, setSpeaking] = useState(false);
    return (
        <header className="flex min-w-0 shrink-0 flex-col">
            <div className="flex min-h-14 min-w-0 flex-wrap items-center gap-2 py-2" ref={flowInside}>
                <h1 className="text-app-compact me-auto font-semibold max-sm:sr-only">{page.title}</h1>
                <PeriodLink
                    ariaLabel={periodCopy.period.value}
                    className="border-app-edge bg-background text-app-ink h-app-control min-w-0 gap-2 border px-3 font-sans font-medium max-sm:me-auto"
                    label={
                        choice === null && scoped.ledger.firstDayOfMonth === 1
                            ? date.monthYear(scoped.filters.period.key)
                            : label
                    }
                    scoped={scoped}
                    variant="quiet"
                />
                {setup ? (
                    <Button nativeButton={false} variant="outline" render={<Link to="/import" />}>
                        {page.import}
                    </Button>
                ) : (
                    <AccountRow inline />
                )}
                <div className="flex shrink-0 items-center gap-1" data-flow-group>
                    <Button
                        aria-label={voice.button.value}
                        onClick={() => setSpeaking(true)}
                        size="icon"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={Mic01Icon} strokeWidth={2} />
                    </Button>
                    {setup ? null : (
                        <DropdownMenu>
                            <DropdownMenuTrigger
                                render={
                                    <Button
                                        aria-label={page.more.value}
                                        className="max-sm:size-11"
                                        size="icon"
                                        type="button"
                                        variant="ghost"
                                    />
                                }
                            >
                                <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={2} />
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-52" sideOffset={8}>
                                <DropdownMenuItem render={<Link to="/import" />}>
                                    <HugeiconsIcon icon={Upload01Icon} strokeWidth={2} />
                                    {page.import}
                                </DropdownMenuItem>
                                {setup ? null : (
                                    <DropdownMenuItem onClick={onExport}>
                                        <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />
                                        {page.export}
                                    </DropdownMenuItem>
                                )}
                                {onMarkAll ? (
                                    <>
                                        <DropdownMenuSeparator />
                                        <DropdownMenuItem onClick={onMarkAll}>
                                            <HugeiconsIcon icon={TickDouble02Icon} strokeWidth={2} />
                                            {review.markAll}
                                        </DropdownMenuItem>
                                    </>
                                ) : null}
                                {reviewing || setup ? null : (
                                    <>
                                        <DropdownMenuSeparator />
                                        <div className="text-app-caption text-muted-foreground grid grid-cols-[1fr_auto] items-center gap-x-3 gap-y-1.5 px-2 py-1.5">
                                            <span>{filters.find}</span>
                                            <Kbd>/</Kbd>
                                            <span>{detail.hints.move}</span>
                                            <Kbd>J K</Kbd>
                                            <span>{detail.hints.close}</span>
                                            <Kbd>Esc</Kbd>
                                        </div>
                                    </>
                                )}
                            </DropdownMenuContent>
                        </DropdownMenu>
                    )}
                    <Button
                        className={
                            setup
                                ? "max-sm:w-9 max-sm:px-0"
                                : "bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground shadow-(--shadow-app-tint) max-sm:w-9 max-sm:px-0"
                        }
                        onClick={onAdd}
                        type="button"
                        variant={setup ? "outline" : "ghost"}
                    >
                        <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                        <span className="max-sm:sr-only">{transfers ? page.newTransfer : add.entry}</span>
                    </Button>
                </div>
            </div>
            {setup ? null : (
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 border-b @5xl:flex-nowrap">
                    <div className="w-full min-w-0 @5xl:w-auto @5xl:flex-1">
                        <ViewTabs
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
                    {toolbar}
                </div>
            )}
            <VoiceSheet onClose={() => setSpeaking(false)} open={speaking} />
        </header>
    );
}
