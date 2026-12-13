import CheckIcon from "@hugeicons/core-free-icons/CheckIcon";
import Copy01Icon from "@hugeicons/core-free-icons/Copy01Icon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Download04Icon from "@hugeicons/core-free-icons/Download04Icon";
import Link01Icon from "@hugeicons/core-free-icons/Link01Icon";
import LinkSquare02Icon from "@hugeicons/core-free-icons/LinkSquare02Icon";
import MoreVerticalIcon from "@hugeicons/core-free-icons/MoreVerticalIcon";
import PencilEdit01Icon from "@hugeicons/core-free-icons/PencilEdit01Icon";
import { Button } from "panelui-web/button";
import { Menu } from "panelui-web/menu";

import { Glyph } from "@/components/dashboard/accounts/glyph";
import { MenuContent } from "@/components/ui/menu-content";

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
    const { rowMenu } = words.copy;
    return (
        <Menu>
            <Menu.Trigger
                render={
                    <Button
                        aria-label={rowMenu.more({ name: report.name }).value}
                        className={className}
                        size="icon-sm"
                        variant="ghost"
                    />
                }
            >
                <Glyph icon={MoreVerticalIcon} size={16} />
            </Menu.Trigger>
            <MenuContent align="end" className="w-60" sideOffset={4}>
                <Menu.Item onClick={() => actions.open(report.id)}>
                    <Glyph icon={LinkSquare02Icon} size={16} />
                    {rowMenu.open}
                </Menu.Item>
                <Menu.Item onClick={() => actions.rename(report.id)}>
                    <Glyph icon={PencilEdit01Icon} size={16} />
                    {rowMenu.rename}
                </Menu.Item>
                <Menu.Item onClick={() => actions.duplicate(report.id)}>
                    <Glyph icon={Copy01Icon} size={16} />
                    {rowMenu.duplicate}
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item onClick={() => actions.share(report.id)}>
                    <Glyph icon={Link01Icon} size={16} />
                    {rowMenu.share}
                </Menu.Item>
                <Menu.Item onClick={() => actions.export(report.id)}>
                    <Glyph icon={Download04Icon} size={16} />
                    {rowMenu.export}
                </Menu.Item>
                <Menu.Separator />
                <Menu.Item onClick={() => actions.remove(report.id)} variant="destructive">
                    <Glyph icon={Delete02Icon} size={16} />
                    {rowMenu.delete}
                </Menu.Item>
            </MenuContent>
        </Menu>
    );
}

const CAPTION = "text-muted-foreground px-2 pt-1.5 pb-0.5 text-app-caption font-medium";

interface ReportSwitcherProps {
    actions: ReportActions;
    activeId: string | undefined;
    onAll: () => void;
    reports: readonly SavedReport[];
    words: ReportWords;
}

/** The active report's menu: switch to another saved one, or act on this one. */
export function ReportSwitcher({ actions, activeId, onAll, reports, words }: ReportSwitcherProps) {
    const { copy } = words;
    const { rowMenu, saved } = copy;
    const active = reports.find((report) => report.id === activeId);
    const ordered = reports.toSorted((a, b) => b.openedAt - a.openedAt);
    return (
        <Menu>
            <Menu.Trigger
                render={<Button aria-label={saved.menu.value} className="size-8" size="icon-sm" variant="ghost" />}
            >
                <Glyph icon={MoreVerticalIcon} size={16} />
            </Menu.Trigger>
            <MenuContent align="end" className="w-64" sideOffset={4}>
                <div className={CAPTION}>{saved.menu}</div>
                {ordered.length === 0 ? (
                    <p className="text-muted-foreground text-app-label px-2 py-1.5">{saved.none}</p>
                ) : (
                    <div className="max-h-64 overflow-y-auto">
                        {ordered.map((report) => (
                            <Menu.Item key={report.id} onClick={() => actions.open(report.id)}>
                                <span className="flex size-4 shrink-0 items-center justify-center">
                                    {report.id === activeId ? <Glyph icon={CheckIcon} size={14} /> : null}
                                </span>
                                <span className="min-w-0 flex-1 truncate">{report.name}</span>
                            </Menu.Item>
                        ))}
                    </div>
                )}
                {active ? (
                    <>
                        <Menu.Separator />
                        <Menu.Item onClick={() => actions.rename(active.id)}>
                            <Glyph icon={PencilEdit01Icon} size={16} />
                            {rowMenu.rename}
                        </Menu.Item>
                        <Menu.Item onClick={() => actions.duplicate(active.id)}>
                            <Glyph icon={Copy01Icon} size={16} />
                            {rowMenu.duplicate}
                        </Menu.Item>
                        <Menu.Item onClick={() => actions.share(active.id)}>
                            <Glyph icon={Link01Icon} size={16} />
                            {rowMenu.share}
                        </Menu.Item>
                        <Menu.Item onClick={() => actions.export(active.id)}>
                            <Glyph icon={Download04Icon} size={16} />
                            {rowMenu.export}
                        </Menu.Item>
                        <Menu.Item onClick={() => actions.remove(active.id)} variant="destructive">
                            <Glyph icon={Delete02Icon} size={16} />
                            {rowMenu.delete}
                        </Menu.Item>
                    </>
                ) : null}
                <Menu.Separator />
                <Menu.Item onClick={onAll}>{saved.all}</Menu.Item>
            </MenuContent>
        </Menu>
    );
}
