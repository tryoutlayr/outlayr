"use client";

import { useEventListener, useOnChange, useTimers } from "@outlayr/shared/lifecycle";
import { useLocation, useNavigate } from "@tanstack/react-router";
import { useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import {
    Command,
    CommandDialog,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandShortcut,
} from "@/components/ui/command";
import { Kbd } from "@/components/ui/kbd";
import { viewTransition } from "@/lib/motion";

import { SECTION_GROUPS } from "./directory";
import type { SectionId } from "./directory";
import { matchesSearch, useSettingsRegistry } from "./registry";
import type { SearchDestination, SearchEntry, SearchField } from "./registry";
import { SettingsSearchContext } from "./search-context";
import { requestSettingTarget, takeSettingTarget } from "./search-target";

const isComposing = (event: { isComposing?: boolean; keyCode?: number }) =>
    event.isComposing === true || event.keyCode === 229;

const isEditable = (target: EventTarget | null) => {
    if (!(target instanceof HTMLElement)) {
        return false;
    }
    if (target.isContentEditable) {
        return true;
    }
    return (
        target.closest(
            "input, textarea, select, [contenteditable='true'], [role='textbox'], [role='combobox'], [role='searchbox']"
        ) !== null
    );
};

const otherLayerOpen = () =>
    document.querySelector(
        "[role='dialog'], [role='alertdialog'], [data-slot='dialog-content'], [data-slot='sheet-content'], [data-slot='menu-content'], [data-slot='select-content'], [data-slot='popover-content'], [role='menu']"
    ) !== null;

const visibleTarget = (selector: string) =>
    [...document.querySelectorAll<HTMLElement>(selector)].find((node) => node.getClientRects().length > 0);

const landOnHeading = () => {
    visibleTarget("[data-settings-heading]")?.focus({ preventScroll: true });
};

const focusControl = (row: HTMLElement) => {
    const selector = "button:not(:disabled), input:not(:disabled), select, textarea, a, [tabindex]";
    const marked = row.querySelector<HTMLElement>("[data-setting-control]") ?? row;
    const target = marked.matches(selector) ? marked : marked.querySelector<HTMLElement>(selector);
    target?.focus({ preventScroll: true });
};

const fieldOrder = (id: SectionId) => {
    for (let index = 0; index < SECTION_GROUPS.length; index += 1) {
        if (SECTION_GROUPS[index]?.includes(id)) {
            return index;
        }
    }
    return SECTION_GROUPS.length;
};

function ResultValue({ value }: { value?: string }) {
    if (!value) {
        return null;
    }
    return <CommandShortcut>{value}</CommandShortcut>;
}

function FieldResult({ entry, onPick }: { entry: SearchField; onPick: (entry: SearchEntry) => void }) {
    return (
        <CommandItem
            className="rounded-app-sm text-app-body min-h-10 px-3"
            onSelect={() => onPick(entry)}
            value={entry.id}
        >
            <span className="min-w-0 flex-1 wrap-anywhere">{entry.label}</span>
            <ResultValue value={entry.value} />
        </CommandItem>
    );
}

function DestinationResult({ entry, onPick }: { entry: SearchDestination; onPick: (entry: SearchEntry) => void }) {
    return (
        <CommandItem
            className="rounded-app-sm text-app-body min-h-10 px-3"
            onSelect={() => onPick(entry)}
            value={entry.id}
        >
            <span className="min-w-0 flex-1 wrap-anywhere">{entry.label}</span>
            <ResultValue value={entry.value} />
        </CommandItem>
    );
}

export function SettingsSearchProvider({ children }: { children: ReactNode }) {
    const copy = useIntlayer("dashboard-settings");
    const { frame } = copy;
    const { destinations, fields } = useSettingsRegistry();
    const navigate = useNavigate();
    const href = useLocation({ select: (location) => location.href });
    const [openState, setOpenState] = useState(false);
    const [query, setQuery] = useState("");
    const [announcement, setAnnouncement] = useState("");
    const opener = useRef<HTMLElement | null>(null);
    const timers = useTimers();
    const open = () => {
        const active = document.activeElement;
        opener.current = active instanceof HTMLElement && active !== document.body ? active : null;
        setQuery("");
        setOpenState(true);
    };
    const restoreFocus = () => {
        const from = opener.current;
        opener.current = null;
        return from?.isConnected ? from : null;
    };

    const focusTarget = (request: ReturnType<typeof takeSettingTarget>) => {
        if (request === null) {
            return;
        }
        let done = false;
        let stopTimeout: (() => void) | null = null;
        let stopMark: (() => void) | null = null;
        const observer = new MutationObserver(() => {
            if (attempt()) {
                cleanup();
            }
        });
        const cleanup = () => {
            done = true;
            observer.disconnect();
            stopTimeout?.();
        };
        const attempt = () => {
            if (done) {
                return true;
            }
            if (request.fieldId === undefined) {
                const heading = visibleTarget("[data-settings-heading]");
                heading?.focus({ preventScroll: true });
                return heading !== undefined;
            }
            const row = visibleTarget(`[data-setting-field="${CSS.escape(request.fieldId)}"]`);
            if (!row) {
                return false;
            }
            row.scrollIntoView({ block: "nearest", inline: "nearest" });
            focusControl(row);
            row.dataset.settingMarked = "";
            stopMark?.();
            stopMark = timers.after(680, () => {
                delete row.dataset.settingMarked;
            });
            done = true;
            observer.disconnect();
            stopTimeout?.();
            return true;
        };
        if (attempt()) {
            return;
        }
        observer.observe(document.body, { childList: true, subtree: true });
        stopTimeout = timers.after(1600, () => {
            cleanup();
            landOnHeading();
            if (request.fieldId !== undefined) {
                setAnnouncement(frame.missingResult({ name: request.label }).value);
            }
        });
    };

    const processTarget = () => {
        const request = takeSettingTarget();
        if (request !== null) {
            timers.frame(() => focusTarget(request));
        }
    };
    useOnChange([href], () => {
        processTarget();
        return undefined;
    });
    useEventListener(
        (listener: (event: KeyboardEvent) => void) => {
            window.addEventListener("keydown", listener);
            return () => window.removeEventListener("keydown", listener);
        },
        (event) => {
            if (
                event.defaultPrevented ||
                event.key !== "/" ||
                event.metaKey ||
                event.ctrlKey ||
                event.altKey ||
                openState ||
                isComposing(event) ||
                isEditable(event.target) ||
                otherLayerOpen()
            ) {
                return;
            }
            event.preventDefault();
            open();
        }
    );

    const pick = (entry: SearchEntry) => {
        setOpenState(false);
        setQuery("");
        requestSettingTarget({
            fieldId: entry.kind === "field" ? entry.id : undefined,
            label: entry.label,
            section: entry.section,
        });
        void navigate({
            search: entry.search,
            to: entry.route,
            viewTransition: viewTransition("instant"),
        }).then(processTarget);
    };

    const needle = query.trim();
    const filteredDestinations =
        needle === ""
            ? destinations
            : destinations.filter((entry) => matchesSearch(needle, entry.label, entry.aliases));
    const matchedFields =
        needle === "" ? [] : fields.filter((entry) => matchesSearch(needle, entry.label, entry.aliases));
    const groupedFields = SECTION_GROUPS.flatMap((group) =>
        group
            .map((section) => ({
                fields: matchedFields.filter((entry) => entry.section === section),
                section,
            }))
            .filter((item) => item.fields.length > 0)
    ).toSorted((left, right) => fieldOrder(left.section) - fieldOrder(right.section));
    const empty = needle !== "" && groupedFields.length === 0 && filteredDestinations.length === 0;
    const keyDown = (event: ReactKeyboardEvent<HTMLInputElement>) => {
        if (isComposing(event)) {
            return;
        }
        if (event.key !== "Escape") {
            return;
        }
        event.preventDefault();
        event.stopPropagation();
        event.nativeEvent.stopPropagation();
        if (query === "") {
            setOpenState(false);
        } else {
            setQuery("");
        }
    };

    // Reset the announcement when the dialog opens again.
    useOnChange([openState], () => {
        if (openState) {
            setAnnouncement("");
        }
        return undefined;
    });

    return (
        <SettingsSearchContext value={{ open, openState, setOpen: setOpenState }}>
            {children}
            <CommandDialog
                className="app-settings-search top-[8.5rem] block w-[min(36.25rem,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-[36.25rem]"
                description={frame.searchLabel.value}
                finalFocus={restoreFocus}
                onOpenChange={(next) => {
                    setOpenState(next);
                    if (!next) {
                        setQuery("");
                    }
                }}
                open={openState}
                title={frame.searchLabel.value}
            >
                <Command label={frame.searchLabel.value} shouldFilter={false}>
                    <CommandInput
                        autoFocus
                        className="text-app-body"
                        onKeyDown={keyDown}
                        onValueChange={setQuery}
                        placeholder={frame.findSetting.value}
                        value={query}
                    >
                        <Kbd className="border-app-rule bg-app-bg text-app-muted rounded-app-xs max-sm:hidden">
                            {frame.escapeHint}
                        </Kbd>
                        <button
                            className="text-app-ink text-app-label rounded-app-xs px-1 font-medium sm:hidden"
                            onClick={() => {
                                setOpenState(false);
                                setQuery("");
                            }}
                            type="button"
                        >
                            {copy.account.cancel}
                        </button>
                    </CommandInput>
                    <CommandList className="max-h-[min(26rem,60dvh)] p-2">
                        {empty ? (
                            <div className="flex flex-col items-center gap-2 py-8 text-center">
                                <span className="text-app-muted text-app-body">{frame.searchEmpty}</span>
                                <button
                                    className="text-app-ink text-app-label rounded-app-sm focus-visible:ring-app-tint/25 px-2 py-1 font-medium outline-none hover:underline focus-visible:ring-2"
                                    onClick={() => setQuery("")}
                                    type="button"
                                >
                                    {frame.clearSearch}
                                </button>
                            </div>
                        ) : (
                            <>
                                {groupedFields.map(({ fields: rows, section }) => (
                                    <CommandGroup heading={copy.sections[section].value} key={section}>
                                        {rows.map((entry) => (
                                            <FieldResult entry={entry} key={entry.id} onPick={pick} />
                                        ))}
                                    </CommandGroup>
                                ))}
                                {filteredDestinations.length > 0 ? (
                                    <CommandGroup heading={frame.sectionsGroup.value}>
                                        {filteredDestinations.map((entry) => (
                                            <DestinationResult entry={entry} key={entry.id} onPick={pick} />
                                        ))}
                                    </CommandGroup>
                                ) : null}
                            </>
                        )}
                    </CommandList>
                    <div className="border-app-rule text-app-muted text-app-caption flex shrink-0 items-center gap-3 border-t px-4 py-2.5">
                        <span className="inline-flex items-center gap-1">
                            <Kbd>↑</Kbd>
                            <Kbd>↓</Kbd>
                            {frame.navigateHint}
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <Kbd>↵</Kbd>
                            {frame.openHint}
                        </span>
                        <span className="inline-flex items-center gap-1">
                            <Kbd>{frame.escapeHint}</Kbd>
                            {frame.clearHint}
                        </span>
                    </div>
                </Command>
            </CommandDialog>
            <output aria-live="polite" className="sr-only">
                {announcement}
            </output>
        </SettingsSearchContext>
    );
}
