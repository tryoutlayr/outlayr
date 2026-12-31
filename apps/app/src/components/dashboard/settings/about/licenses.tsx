import { useRef, useState } from "react";
import { useIntlayer } from "react-intlayer";

import { Empty } from "@/components/dashboard/home/empty";
import { useWide } from "@/components/dashboard/insights/use-wide";
import { Button } from "@/components/ui/button";
import { SegmentedControl, SegmentedControlItem } from "@/components/ui/segmented-control";
import { Sheet, SheetBody, SheetContent, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

import nativeLicenses from "../../../../../../native/src/screens/settings/licenses.json";
import glassLicense from "../../../../../vendor/liquid-glass/LICENSE?raw";
import { SettingsSection } from "../parts";

const licenses = [
    ...nativeLicenses,
    { license: "MIT", name: "liquid-glass", pod: false, text: glassLicense, version: "4.0.5" },
];

const NAMED = ["MIT", "Apache-2.0", "ISC"] as const;
const COLLAPSED = 11;
const FILTERS = ["all", ...NAMED, "other"] as const;

type License = (typeof licenses)[number];
type Filter = (typeof FILTERS)[number];

const matches = (filter: Filter, license: string) =>
    filter === "all" || (filter === "other" ? !NAMED.some((name) => name === license) : license === filter);

const isFilter = (value: string): value is Filter => FILTERS.some((each) => each === value);

export function LicensesTab() {
    const wide = useWide();
    const copy = useIntlayer("dashboard-about");
    const [filter, setFilter] = useState<Filter>("all");
    const [expanded, setExpanded] = useState(false);
    const [open, setOpen] = useState<License | null>(null);
    const opener = useRef<HTMLElement | null>(null);
    const restore = () => {
        const from = opener.current;
        opener.current = null;
        return from?.isConnected ? from : null;
    };
    const shown = licenses.filter((row) => matches(filter, row.license));
    const rows = expanded ? shown : shown.slice(0, COLLAPSED);
    const filterLabel = (value: Filter) => {
        if (value === "all") {
            return copy.all;
        }
        return value === "other" ? copy.other : value;
    };
    return (
        <>
            <SettingsSection action={String(licenses.length)} title={copy.licenses}>
                <div className="border-app-rule border-b py-3">
                    <SegmentedControl
                        aria-label={copy.license.value}
                        className="w-full"
                        onValueChange={(picked) => {
                            if (picked && isFilter(picked)) {
                                setFilter(picked);
                                setExpanded(false);
                            }
                        }}
                        value={filter}
                    >
                        {FILTERS.map((value) => (
                            <SegmentedControlItem
                                className="text-app-caption sm:text-app-label px-2"
                                key={value}
                                value={value}
                            >
                                {filterLabel(value)}
                            </SegmentedControlItem>
                        ))}
                    </SegmentedControl>
                </div>
                {shown.length === 0 ? (
                    <Empty
                        action={
                            <Button
                                onClick={() => {
                                    setFilter("all");
                                    setExpanded(false);
                                }}
                                size="sm"
                                variant="outline"
                            >
                                {copy.showAll}
                            </Button>
                        }
                        kind="panel"
                        title={copy.licensesEmpty}
                    />
                ) : (
                    <div className={expanded ? "max-h-[26rem] [scrollbar-gutter:stable] overflow-y-auto" : undefined}>
                        <Table aria-label={copy.licenses.value}>
                            <TableHeader
                                className={
                                    expanded ? "[&_th]:bg-app-bg [&_th]:sticky [&_th]:top-0 [&_th]:z-1" : undefined
                                }
                            >
                                <TableRow>
                                    <TableHead>{copy.package}</TableHead>
                                    <TableHead>{copy.versionColumn}</TableHead>
                                    <TableHead align="end">{copy.license}</TableHead>
                                </TableRow>
                            </TableHeader>
                            <TableBody>
                                {rows.map((row) => (
                                    <TableRow key={row.name}>
                                        <TableCell className="max-w-65 min-w-32 font-medium wrap-anywhere">
                                            <button
                                                className="focus-visible:ring-app-tint/25 rounded-app-xs text-left wrap-anywhere outline-none hover:underline focus-visible:ring-2"
                                                onClick={() => {
                                                    const active = document.activeElement;
                                                    opener.current = active instanceof HTMLElement ? active : null;
                                                    setOpen(row);
                                                }}
                                                type="button"
                                            >
                                                {row.name}
                                            </button>
                                        </TableCell>
                                        <TableCell className="text-app-muted text-app-label whitespace-nowrap">
                                            {row.version}
                                        </TableCell>
                                        <TableCell
                                            align="end"
                                            className="text-app-muted text-app-label whitespace-nowrap"
                                        >
                                            {row.license}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </div>
                )}
                <div className="border-app-rule flex items-center justify-between gap-3 border-t py-3">
                    <span className="text-app-muted text-app-label">
                        {copy.ofTotal({ shown: rows.length, total: shown.length })}
                    </span>
                    {shown.length > COLLAPSED ? (
                        <Button onClick={() => setExpanded(!expanded)} size="sm" variant="outline">
                            {expanded ? copy.showLess : copy.showAll}
                        </Button>
                    ) : null}
                </div>
            </SettingsSection>
            <Sheet
                onOpenChange={(next) => next || setOpen(null)}
                open={open !== null}
                // Settings surfaces come and go faster than the app's sheets: about 200ms.
                physics={{ response: 0.14 }}
                side={wide ? "right" : "bottom"}
            >
                <SheetContent finalFocus={restore}>
                    <SheetHeader>
                        <SheetTitle className="wrap-anywhere">{open?.name}</SheetTitle>
                    </SheetHeader>
                    <SheetBody>
                        <dl className="border-app-rule text-app-label mb-3 border-b">
                            <div className="border-app-rule flex justify-between border-t py-2.5">
                                <dt className="text-app-muted">{copy.versionColumn}</dt>
                                <dd>{open?.version}</dd>
                            </div>
                            <div className="border-app-rule flex justify-between border-t py-2.5">
                                <dt className="text-app-muted">{copy.license}</dt>
                                <dd className="font-medium">{open?.license}</dd>
                            </div>
                        </dl>
                        <p className="text-app-muted text-app-label wrap-anywhere whitespace-pre-wrap">
                            {open?.text || copy.noText}
                        </p>
                    </SheetBody>
                    <SheetFooter className="border-app-rule flex justify-end border-t px-4 py-3">
                        <Button variant="default" onClick={() => setOpen(null)} size="sm">
                            {copy.done}
                        </Button>
                    </SheetFooter>
                </SheetContent>
            </Sheet>
        </>
    );
}
