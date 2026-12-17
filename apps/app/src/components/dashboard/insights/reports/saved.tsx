import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import type { SavedReport } from "./store";
import type { ReportWords } from "./words";

export interface ReportActions {
    duplicate: (id: string) => void;
    export: (id: string) => void;
    open: (id: string) => void;
    remove: (id: string) => void;
    rename: (id: string) => void;
    share: (id: string) => void;
}

function Actions({
    actions,
    report,
    words,
    withOpen,
}: {
    actions: ReportActions;
    report: SavedReport;
    words: ReportWords;
    withOpen: boolean;
}) {
    const { rowMenu } = words.copy;
    return (
        <>
            {withOpen ? (
                <DropdownMenuItem onClick={() => actions.open(report.id)}>{rowMenu.open}</DropdownMenuItem>
            ) : null}
            <DropdownMenuItem onClick={() => actions.rename(report.id)}>{rowMenu.rename}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.duplicate(report.id)}>{rowMenu.duplicate}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => actions.share(report.id)}>{rowMenu.share}</DropdownMenuItem>
            <DropdownMenuItem onClick={() => actions.export(report.id)}>{rowMenu.export}</DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => actions.remove(report.id)} variant="destructive">
                {rowMenu.delete}
            </DropdownMenuItem>
        </>
    );
}

export function RowMenu({
    actions,
    className = "",
    report,
    words,
}: {
    actions: ReportActions;
    className?: string;
    report: SavedReport;
    words: ReportWords;
}) {
    return (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <Button
                        aria-label={words.copy.rowMenu.more({ name: report.name }).value}
                        className={className}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={16} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-52" sideOffset={4}>
                <Actions actions={actions} report={report} withOpen words={words} />
            </DropdownMenuContent>
        </DropdownMenu>
    );
}
