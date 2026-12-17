"use client";

import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { Link, useLocation, useNavigate } from "@tanstack/react-router";
import { Fragment, useState } from "react";
import type { Dispatch, SetStateAction } from "react";
import { useIntlayer } from "react-intlayer";

import {
    Select,
    SelectContent,
    SelectGroup,
    SelectIcon,
    SelectItem,
    SelectSeparator,
    SelectTrigger,
} from "@/components/ui/select";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { SECTION_GROUPS, SECTION_IDS, SECTION_META, sectionIdOfPathname, useSettingsLive } from "./directory";
import { requestSettingTarget } from "./search-target";

const chevronIcon = ArrowDown01Icon;

const SECTION_SET = new Set<string>(SECTION_IDS);

export function SectionSelect() {
    const copy = useIntlayer("dashboard-settings");
    const { sections } = copy;
    const pathname = useLocation({ select: (location) => location.pathname });
    const navigate = useNavigate();
    const live = useSettingsLive();
    const timers = useTimers();
    const [open, setOpen] = useState(false);
    const current = sectionIdOfPathname(pathname) ?? "profile";
    const meta = SECTION_META[current];
    const CurrentIcon = meta.icon;
    useOnChange([open], () => {
        if (!open) {
            return undefined;
        }
        return timers.frame(() => {
            const selected = document.querySelector<HTMLElement>(
                "[data-slot='select-content'] [data-slot='select-item'][data-selected]"
            );
            selected?.scrollIntoView({ block: "center" });
        });
    });
    const commit = (next: string) => {
        if (!SECTION_SET.has(next)) {
            return;
        }
        const id = SECTION_IDS.find((each) => each === next);
        if (id === undefined) {
            return;
        }
        const destination = SECTION_META[id].to;
        const same = id === current;
        if (same && pathname === destination) {
            setOpen(false);
            return;
        }
        setOpen(false);
        requestSettingTarget({ label: sections[id].value, section: id });
        void navigate({ to: destination, viewTransition: viewTransition("dissolve") });
    };
    return (
        <Select
            variant="spacious"
            modal={false}
            onOpenChange={(next) => setOpen(next)}
            onValueChange={(next) => {
                if (next !== null) {
                    commit(next);
                }
            }}
            open={open}
            value={current}
        >
            <SelectTrigger
                data-settings-heading
                aria-label={`${copy.frame.settingsSection.value}: ${sections[current].value}`}
                className="border-app-rule bg-app-input text-app-body text-app-ink focus-visible:border-app-tint focus-visible:ring-app-tint/22 rounded-app-sm h-11 min-w-[10rem] flex-1 justify-start gap-[9px] border px-3 text-start font-medium shadow-none"
            >
                <HugeiconsIcon className="text-app-muted size-[17px] shrink-0" icon={CurrentIcon} strokeWidth={1.6} />
                <span className="min-w-0 flex-1 wrap-anywhere">{sections[current]}</span>
                <SelectIcon className="ms-auto">
                    <HugeiconsIcon className="size-4" icon={chevronIcon} strokeWidth={1.8} />
                </SelectIcon>
            </SelectTrigger>
            <SelectContent className="w-[min(22.375rem,calc(100vw-2rem))] max-w-[calc(100vw-2rem)] p-[5px]">
                {SECTION_GROUPS.map((group, index) => (
                    <Fragment key={group[0]}>
                        {index > 0 ? <SelectSeparator /> : null}
                        <SelectGroup>
                            {group.map((id) => {
                                const hint = live.hints[id];
                                return (
                                    <SelectItem
                                        className="rounded-app-sm text-app-body h-11 min-h-11 px-3 py-0 font-medium"
                                        key={id}
                                        label={sections[id].value}
                                        value={id}
                                    >
                                        <span className="flex min-w-0 items-center gap-2">
                                            <span className="min-w-0 flex-1 wrap-anywhere">{sections[id]}</span>
                                            {hint ? (
                                                <span
                                                    className={cn(
                                                        "text-app-label shrink-0 font-normal",
                                                        hint.tone === "warn" ? "text-app-warn" : "text-app-muted"
                                                    )}
                                                >
                                                    {hint.label}
                                                </span>
                                            ) : null}
                                        </span>
                                    </SelectItem>
                                );
                            })}
                        </SelectGroup>
                    </Fragment>
                ))}
            </SelectContent>
        </Select>
    );
}

export function PhoneSectionBar({ setActionSlot }: { setActionSlot: Dispatch<SetStateAction<HTMLElement | null>> }) {
    const copy = useIntlayer("dashboard-settings").frame;
    const pathname = useLocation({ select: (location) => location.pathname });
    if (pathname === "/settings") {
        return null;
    }
    return (
        <div className="bg-app-page sticky top-[calc(52px+env(safe-area-inset-top))] z-10 -mx-4 flex min-h-[58px] flex-wrap items-center gap-2 px-4 py-2 sm:-mx-6 sm:px-6 lg:hidden">
            <Link
                aria-label={copy.backToSettings.value}
                className="text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-sm -ms-2 grid size-11 shrink-0 place-items-center outline-none focus-visible:ring-2"
                to="/settings"
                viewTransition={viewTransition("push-left", { back: true })}
            >
                <HugeiconsIcon icon={ArrowLeft01Icon} size={18} strokeWidth={1.8} />
            </Link>
            <SectionSelect />
            <div className="flex shrink-0 items-center gap-2 empty:hidden" ref={setActionSlot} />
        </div>
    );
}
