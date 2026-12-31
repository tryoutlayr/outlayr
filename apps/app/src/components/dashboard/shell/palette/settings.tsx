import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import PaintBoardIcon from "@hugeicons/core-free-icons/PaintBoardIcon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import { useNavigate } from "@tanstack/react-router";
import { useIntlayer } from "react-intlayer";

import { SECTION_GROUPS, SECTION_META } from "@/components/dashboard/settings/directory";
import { matchesSearch, useSettingsRegistry } from "@/components/dashboard/settings/registry";
import type { SearchEntry } from "@/components/dashboard/settings/registry";
import { announceSettingTarget, requestSettingTarget } from "@/components/dashboard/settings/search-target";
import { matchesCommand } from "@/components/ui/command";
import { viewTransition } from "@/lib/motion";

import { useJobRows } from "./jobs";
import { PaletteList, rowIcon } from "./list";
import type { PaletteGroup, PaletteRow } from "./list";
import { usePalette } from "./pages";

/** Every section and field of Settings, with the two commands that live there. */
export function SettingsPage() {
    const { leave, query } = usePalette();
    const copy = useIntlayer("dashboard-settings");
    const { palette: shell } = useIntlayer("dashboard-shell");
    const { destinations, fields } = useSettingsRegistry();
    const { exportRow, syncRow } = useJobRows();
    const navigate = useNavigate();
    const rowOf = (entry: SearchEntry): PaletteRow => {
        if (entry.id === "sync.now") {
            return syncRow;
        }
        if (entry.id === "preferences.theme") {
            return { icon: rowIcon(Sun03Icon), label: entry.label, page: "theme", value: entry.id };
        }
        const icon = entry.id === "preferences.accent" ? PaintBoardIcon : SECTION_META[entry.section].icon;
        return {
            aside: entry.value ? (
                <span className="text-muted-foreground text-app-caption shrink-0">{entry.value}</span>
            ) : null,
            icon: rowIcon(icon),
            label: entry.label,
            run: () => {
                leave(() => {
                    requestSettingTarget({
                        fieldId: entry.kind === "field" ? entry.id : undefined,
                        label: entry.label,
                        section: entry.section,
                    });
                    void navigate({
                        search: entry.search,
                        to: entry.route,
                        viewTransition: viewTransition("instant"),
                    }).then(announceSettingTarget);
                });
            },
            value: entry.id,
            verb: "go",
        };
    };
    const listed = (ids: readonly string[]) =>
        ids.flatMap((id) => {
            const entry = [...destinations, ...fields].find((each) => each.id === id);
            return entry ? [rowOf(entry)] : [];
        });
    const first: PaletteGroup[] = [
        {
            heading: copy.title,
            key: "open",
            rows: [
                {
                    icon: rowIcon(ArrowUpRight01Icon),
                    label: shell.open.value,
                    run: () => {
                        leave(() => {
                            void navigate({ to: "/settings" });
                        });
                    },
                    value: "settings-open",
                    verb: "go",
                },
            ],
        },
        {
            heading: copy.appearance.title,
            key: "appearance",
            rows: listed(["preferences.theme", "preferences.accent"]),
        },
        {
            heading: copy.sections.account,
            key: "account",
            rows: listed(["section.profile", "section.currency"]),
        },
        { heading: copy.sections.data, key: "data", rows: [exportRow, syncRow] },
    ];
    const found = (): PaletteGroup[] => {
        const needle = query.trim();
        const matches = (entry: SearchEntry) => matchesSearch(needle, entry.label, entry.aliases);
        const commands = [exportRow].filter((row) => matchesCommand(row.label, needle));
        const sections = SECTION_GROUPS.flat();
        // A command that matches comes first, with its section.
        const ordered =
            commands.length > 0 ? ["data" as const, ...sections.filter((each) => each !== "data")] : sections;
        return [
            ...ordered.map((section) => ({
                heading: copy.sections[section],
                key: section,
                rows: [
                    ...(section === "data" ? commands : []),
                    ...fields.filter((entry) => entry.section === section && matches(entry)).map(rowOf),
                ],
            })),
            { heading: copy.frame.sectionsGroup, key: "sections", rows: destinations.filter(matches).map(rowOf) },
        ].filter((group) => group.rows.length > 0);
    };
    return <PaletteList groups={query.trim() === "" ? first : found()} />;
}
