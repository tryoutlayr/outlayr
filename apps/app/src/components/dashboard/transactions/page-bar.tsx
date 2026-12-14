import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import Mic01Icon from "@hugeicons/core-free-icons/Mic01Icon";
import MoreHorizontalIcon from "@hugeicons/core-free-icons/MoreHorizontalIcon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import Upload01Icon from "@hugeicons/core-free-icons/Upload01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { Link } from "@tanstack/react-router";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { useWide } from "@/components/dashboard/insights/use-wide";
import { PageBar } from "@/components/dashboard/shell/page-bar";
import { MenuContent } from "@/components/ui/menu-content";

import { PeriodChip } from "./period-chip";
import type { PageSearch, SearchPatch } from "./search";
import { VoiceSheet } from "./voice-sheet";

interface TransactionsBarProps {
    onExport: () => void;
    onMarkAll?: (() => void) | null;
    search: PageSearch;
    setSearch: (patch: SearchPatch) => void;
    reviewing: boolean;
    setup: boolean;
    transfers: boolean;
}

export function TransactionsBar({
    onExport,
    onMarkAll,
    setup,
    transfers,
    search,
    setSearch,
    reviewing,
}: TransactionsBarProps) {
    const { page, filters, review } = useIntlayer("dashboard-ledger");
    const { detail } = useIntlayer("dashboard-transactions");
    const { add } = useIntlayer("dashboard");
    const voice = useIntlayer("dashboard-voice");
    const { open } = useAccountFlows();
    const [speaking, setSpeaking] = useState(false);
    const wide = useWide();
    const actions = (
        <div className="flex min-w-0 flex-wrap items-center gap-1.5 max-lg:pt-2">
            {setup ? null : (
                <Button className="max-lg:hidden" onClick={onExport} size="sm" variant="outline">
                    <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />
                    {page.export}
                </Button>
            )}
            <div className="me-auto min-w-0 lg:me-0">
                <PeriodChip search={search} setSearch={setSearch} />
            </div>
            {onMarkAll ? (
                <Button className="max-sm:h-11" onClick={onMarkAll} size="sm" variant="outline">
                    <HugeiconsIcon icon={TickDouble02Icon} strokeWidth={2} />
                    <span className="@max-lg:sr-only">{review.markAll}</span>
                </Button>
            ) : null}
            <span className="flex-1 max-lg:hidden" />
            <Menu>
                <Menu.Trigger
                    aria-label={page.more.value}
                    render={<Button className="max-sm:size-11" size="icon" variant="ghost" />}
                >
                    <HugeiconsIcon icon={MoreHorizontalIcon} strokeWidth={2} />
                </Menu.Trigger>
                <MenuContent align="end" className="w-48" sideOffset={8}>
                    <Menu.Item render={<Link to="/import" />}>
                        <HugeiconsIcon icon={Upload01Icon} strokeWidth={2} />
                        {page.import}
                    </Menu.Item>
                    {setup ? null : (
                        <Menu.Item onClick={onExport}>
                            <HugeiconsIcon icon={Download01Icon} strokeWidth={2} />
                            {page.export}
                        </Menu.Item>
                    )}
                    {wide && !reviewing && !setup ? (
                        <>
                            <Menu.Separator />
                            <div className="text-app-caption text-muted-foreground grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 px-2 py-1.5">
                                <span>{filters.find}</span>
                                <kbd>/</kbd>
                                <span>{detail.hints.move}</span>
                                <kbd>J K</kbd>
                                <span>{detail.hints.close}</span>
                                <kbd>Esc</kbd>
                            </div>
                        </>
                    ) : null}
                </MenuContent>
            </Menu>
            <Button
                aria-label={voice.button.value}
                className="max-sm:size-11"
                onClick={() => setSpeaking(true)}
                size="icon"
                variant="ghost"
            >
                <HugeiconsIcon icon={Mic01Icon} strokeWidth={2} />
            </Button>
            {setup || !wide || reviewing ? null : (
                <Button onClick={() => open({ kind: transfers ? "transfer" : "entry" })}>
                    <HugeiconsIcon icon={Add01Icon} strokeWidth={2} />
                    {transfers ? page.newTransfer : add.entry}
                </Button>
            )}
        </div>
    );
    return (
        <>
            {wide ? (
                <PageBar title={page.title}>{actions}</PageBar>
            ) : (
                <>
                    <h1 className="sr-only">{page.title}</h1>
                    {actions}
                </>
            )}
            <VoiceSheet onClose={() => setSpeaking(false)} open={speaking} />
        </>
    );
}
