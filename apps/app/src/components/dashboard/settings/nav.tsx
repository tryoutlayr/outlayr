"use client";

import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnChange, useOnMount } from "@outlayr/shared/lifecycle";
import { Link, useLocation } from "@tanstack/react-router";
import { useRef } from "react";
import { useIntlayer } from "react-intlayer";

import { markMotion } from "@/components/ui/flow-motion";
import { Kbd } from "@/components/ui/kbd";
import { viewTransition } from "@/lib/motion";
import { cn } from "@/lib/utils";

import { SECTION_GROUPS, SECTION_META, useSettingsLive } from "./directory";
import type { SectionId, SettingHint } from "./directory";
import { useSettingsSearch } from "./search-context";

export function FindSettingButton({ showKeycap = true }: { showKeycap?: boolean }) {
    const copy = useIntlayer("dashboard-settings");
    const search = useSettingsSearch();
    return (
        <button
            className="border-app-rule bg-app-input text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 rounded-app-sm text-app-label flex h-[38px] w-full shrink-0 items-center gap-2 border px-3 transition-[border-color,color,box-shadow] duration-(--duration-app-press) ease-(--ease-app-dissolve) outline-none focus-visible:ring-3"
            data-settings-search-trigger
            onClick={search.open}
            type="button"
        >
            <HugeiconsIcon className="size-4 shrink-0" icon={Search01Icon} strokeWidth={1.6} />
            <span className="min-w-0 flex-1 truncate text-left">{copy.frame.findSetting}</span>
            {showKeycap ? (
                <Kbd className="border-app-rule bg-app-bg text-app-muted rounded-app-xs h-5 min-w-5 px-1.5">/</Kbd>
            ) : null}
        </button>
    );
}

function RailRow({ hint, id }: { hint?: SettingHint; id: SectionId }) {
    const { sections } = useIntlayer("dashboard-settings");
    const { icon: Icon, to } = SECTION_META[id];
    return (
        <Link
            activeOptions={{ exact: false }}
            activeProps={{ "aria-current": "page", "data-on": "" }}
            className="app-settings-nav-row text-app-label text-app-muted hover:text-app-ink focus-visible:ring-app-tint/25 group rounded-app-sm relative flex h-[38px] min-w-0 items-center gap-[10px] px-3 font-medium outline-none focus-visible:ring-2"
            data-setting-section={id}
            to={to}
            viewTransition={viewTransition("dissolve")}
        >
            <HugeiconsIcon className="relative shrink-0" icon={Icon} size={17} strokeWidth={1.6} />
            <span className="relative min-w-0 flex-1 wrap-anywhere">{sections[id]}</span>
            {hint ? (
                <span
                    className={cn(
                        "text-app-caption relative shrink-0 font-normal tabular-nums",
                        hint.tone === "warn" ? "text-app-warn" : "text-app-muted"
                    )}
                >
                    {hint.label}
                </span>
            ) : null}
        </Link>
    );
}

function keepActiveInView(root: HTMLElement | null) {
    const frame = requestAnimationFrame(() => {
        root?.querySelector<HTMLElement>("[data-on]")?.scrollIntoView({ block: "nearest" });
    });
    return () => cancelAnimationFrame(frame);
}

const railMark = markMotion("settings-nav");

export function SettingsNav({ list = false }: { list?: boolean }) {
    const { title } = useIntlayer("dashboard-settings");
    const live = useSettingsLive();
    const pathname = useLocation({ select: (location) => location.pathname });
    const nav = useRef<HTMLElement>(null);
    useLayoutMirror([list], () => railMark(nav.current));
    useOnMount(() => keepActiveInView(nav.current));
    useOnChange([pathname], () => keepActiveInView(nav.current));
    if (list) {
        return <SettingsHubList />;
    }
    return (
        <nav aria-label={title.value} className="relative isolate flex flex-col" ref={nav}>
            <span
                aria-hidden
                className="app-settings-nav-mark pointer-events-none absolute inset-x-0 top-0 -z-1"
                data-flow-mark
                hidden
            />
            {SECTION_GROUPS.map((group, index) => (
                <div
                    className={cn("flex flex-col gap-0.5", index > 0 && "border-app-rule mt-2 border-t pt-2")}
                    key={group[0]}
                >
                    {group.map((id) => (
                        <RailRow hint={live.hints[id]} id={id} key={id} />
                    ))}
                </div>
            ))}
        </nav>
    );
}

export function SettingsHubList() {
    const { sections, title } = useIntlayer("dashboard-settings");
    const live = useSettingsLive();
    return (
        <nav aria-label={title.value} className="flex flex-col">
            {SECTION_GROUPS.map((group, index) => (
                <div className={cn("flex flex-col", index > 0 && "border-app-rule mt-2 border-t pt-2")} key={group[0]}>
                    {group.map((id) => {
                        const { icon: Icon, to } = SECTION_META[id];
                        const hint = live.hints[id];
                        return (
                            <Link
                                className="text-app-body text-app-ink hover:bg-app-hover focus-visible:ring-app-tint/25 rounded-app-sm flex min-h-11 items-center gap-3 px-1 outline-none focus-visible:ring-2"
                                data-setting-section={id}
                                key={id}
                                to={to}
                                viewTransition={viewTransition("push-left")}
                            >
                                <HugeiconsIcon
                                    className="text-app-muted size-[18px] shrink-0"
                                    icon={Icon}
                                    strokeWidth={1.6}
                                />
                                <span className="min-w-0 flex-1 font-medium wrap-anywhere">{sections[id]}</span>
                                {hint ? (
                                    <span
                                        className={cn(
                                            "text-app-label shrink-0 text-right font-normal",
                                            hint.tone === "warn" ? "text-app-warn" : "text-app-muted"
                                        )}
                                    >
                                        {hint.label}
                                    </span>
                                ) : null}
                            </Link>
                        );
                    })}
                </div>
            ))}
        </nav>
    );
}
