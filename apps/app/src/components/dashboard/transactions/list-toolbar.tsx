import { Menu as MenuPrimitive } from "@base-ui/react/menu";
import ArrowDown01Icon from "@hugeicons/core-free-icons/ArrowDown01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import SlidersHorizontalIcon from "@hugeicons/core-free-icons/SlidersHorizontalIcon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror } from "@outlayr/shared/lifecycle";
import { useState } from "react";
import type { ReactNode, RefObject } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useUrlText } from "@/lib/url-text";
import { cn } from "@/lib/utils";

import type { MerchantView } from "./merchant-groups";
import type { MerchantSortKey } from "./merchant-groups-model";
import { SORTS } from "./options";
import type { Sort } from "./options";
import type { PageQuery, SearchPatch } from "./search";

const SORT_GROUPS: readonly (readonly Sort[])[] = [
    ["newest", "oldest"],
    ["largest", "smallest"],
    ["merchant", "category"],
];
const SORT_ROW =
    "group/dropdown-menu-item data-highlighted:bg-app-highlight data-highlighted:text-app-ink rounded-app-sm text-app-label relative flex min-h-8.5 cursor-default items-center gap-3 px-2 py-1.5 outline-hidden select-none";
const SORT_TRIGGER =
    "text-app-label text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover rounded-app-sm focus-visible:ring-app-tint inline-flex h-9 shrink-0 cursor-pointer items-center gap-1 border-0 bg-transparent px-2 font-normal whitespace-nowrap outline-none focus-visible:ring-2";
const FILTER_BUTTON =
    "text-app-label text-app-ink hover:bg-app-hover data-popup-open:bg-app-hover rounded-app-sm inline-flex h-9 shrink-0 cursor-pointer items-center gap-1.5 border-0 bg-transparent px-2 font-normal whitespace-nowrap";

interface ListToolbarProps {
    actionsAnchor: RefObject<HTMLButtonElement | null>;
    activeFilters: number;
    byMerchant: MerchantView | null;
    matches: number;
    onActionsOpenChange: (open: boolean) => void;
    onClearPicked: () => void;
    pickedCount: number;
    query: PageQuery;
    renderFilters: (close: () => void) => ReactNode;
    searchField: RefObject<HTMLInputElement | null>;
    setSearch: (patch: SearchPatch, options?: { replace?: boolean }) => void;
}

const merchantKeys: readonly [MerchantSortKey, "spent" | "charges" | "latest"][] = [
    ["spending", "spent"],
    ["frequency", "charges"],
    ["latest", "latest"],
];

function SortMenu({ byMerchant, query, setSearch }: Pick<ListToolbarProps, "byMerchant" | "query" | "setSearch">) {
    const { sort: words, columns } = useIntlayer("dashboard-ledger");
    const groups = useIntlayer("dashboard-merchant-groups");
    const label = byMerchant === null ? words[query.sort] : columns.sort;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger className={SORT_TRIGGER} type="button">
                <span className={byMerchant === null ? "" : "max-sm:sr-only"}>{label}</span>
                <HugeiconsIcon icon={ArrowDown01Icon} size={13} strokeWidth={2} />
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-48" sideOffset={6}>
                {byMerchant === null ? (
                    <MenuPrimitive.RadioGroup
                        onValueChange={(value: string) => {
                            const next = SORTS.find((each) => each === value);
                            if (next) {
                                setSearch({ sort: next === "newest" ? null : next });
                            }
                        }}
                        value={query.sort}
                    >
                        {SORT_GROUPS.map((group, index) => (
                            <div key={group[0]}>
                                {index > 0 ? <div className="bg-border -mx-1 my-1 h-px" /> : null}
                                {group.map((each) => (
                                    <MenuPrimitive.RadioItem className={SORT_ROW} closeOnClick key={each} value={each}>
                                        {words[each]}
                                        <MenuPrimitive.RadioItemIndicator className="text-app-tint ms-auto flex items-center">
                                            <HugeiconsIcon icon={Tick02Icon} size={14} strokeWidth={2} />
                                        </MenuPrimitive.RadioItemIndicator>
                                    </MenuPrimitive.RadioItem>
                                ))}
                            </div>
                        ))}
                    </MenuPrimitive.RadioGroup>
                ) : (
                    <>
                        {merchantKeys.map(([key, copy]) => (
                            <DropdownMenuItem key={key} onClick={() => byMerchant.onSort(key)}>
                                {groups[copy]}
                                {byMerchant.sort.by === key ? (
                                    <HugeiconsIcon
                                        className="text-app-tint ms-auto"
                                        icon={Tick02Icon}
                                        strokeWidth={2}
                                    />
                                ) : null}
                            </DropdownMenuItem>
                        ))}
                    </>
                )}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

function SelectionBar({
    actionsAnchor,
    count,
    onActionsOpenChange,
    onClearPicked,
}: {
    actionsAnchor: RefObject<HTMLButtonElement | null>;
    count: number;
    onActionsOpenChange: (open: boolean) => void;
    onClearPicked: () => void;
}) {
    const { bulk } = useIntlayer("dashboard-transactions");
    const words = useIntlayer("dashboard-ledger");
    return (
        <div className="flex min-h-10 flex-wrap items-center gap-2">
            <output className="text-app-label text-app-ink font-medium">
                {bulk.selected({ count: String(count) })}
            </output>
            <span aria-hidden className="bg-border mx-1 h-4 w-px shrink-0" />
            <Button
                className="text-app-label text-muted-foreground hover:text-app-ink h-9 px-2 font-normal"
                onClick={onClearPicked}
                type="button"
                variant="ghost"
            >
                {bulk.clear}
            </Button>
            <Button
                className="text-app-label ms-auto h-9 gap-1.5 px-2 font-normal"
                onClick={() => onActionsOpenChange(true)}
                ref={actionsAnchor}
                type="button"
                variant="ghost"
            >
                {words.selection.actions}
                <Kbd>⌘K</Kbd>
            </Button>
        </div>
    );
}

export function ListToolbar({
    actionsAnchor,
    activeFilters,
    byMerchant,
    matches,
    onActionsOpenChange,
    onClearPicked,
    pickedCount,
    query,
    renderFilters,
    searchField,
    setSearch,
}: ListToolbarProps) {
    const { filters: words, views } = useIntlayer("dashboard-ledger");
    const { filters: labels, nav } = useIntlayer("dashboard");
    const [text, setText] = useUrlText(query.q, (q) => setSearch({ q }, { replace: true }));
    const [searchOpen, setSearchOpen] = useState(() => query.q !== "");
    const [filtersOpen, setFiltersOpen] = useState(false);
    useLayoutMirror([searchOpen], () => {
        if (searchOpen) {
            searchField.current?.focus();
        }
        return undefined;
    });
    if (pickedCount > 0) {
        return (
            <SelectionBar
                actionsAnchor={actionsAnchor}
                count={pickedCount}
                onActionsOpenChange={onActionsOpenChange}
                onClearPicked={onClearPicked}
            />
        );
    }
    const searching = query.q.trim() !== "";
    return (
        <div className="flex min-h-10 w-full min-w-0 items-center justify-end gap-1 @5xl:w-auto @5xl:shrink-0">
            <Button
                aria-label={nav.search.value}
                className="text-muted-foreground hover:bg-app-hover hover:text-app-ink rounded-app-sm text-app-label inline-flex h-9 shrink-0 items-center gap-1.5 border-0 bg-transparent px-2 font-normal md:hidden"
                onClick={() => setSearchOpen(true)}
                type="button"
                variant="ghost"
            >
                <HugeiconsIcon className="shrink-0" icon={Search01Icon} size={16} strokeWidth={2} />
                <span>{nav.search}</span>
            </Button>
            <div
                className={cn(
                    "text-muted-foreground focus-within:bg-app-hover rounded-app-sm flex h-9 min-w-0 flex-1 items-center gap-2 px-2",
                    !searchOpen && "max-md:hidden @5xl:w-9 @5xl:flex-none @5xl:focus-within:w-52",
                    searchOpen && "@5xl:w-52"
                )}
            >
                <button
                    type="button"
                    aria-label={nav.search.value}
                    onClick={() => searchField.current?.focus()}
                    className="shrink-0"
                >
                    <HugeiconsIcon icon={Search01Icon} size={16} strokeWidth={2} />
                </button>
                <input
                    aria-label={words.searchEntries.value}
                    className="text-app-label text-app-ink placeholder:text-muted-foreground h-8 min-w-0 flex-1 bg-transparent outline-none"
                    enterKeyHint="search"
                    onFocus={() => setSearchOpen(true)}
                    onBlur={() => {
                        if (text.trim() === "") {
                            setSearchOpen(false);
                        }
                    }}
                    onChange={(event) => setText(event.target.value)}
                    onKeyDown={(event) => {
                        if (event.key === "Escape") {
                            event.stopPropagation();
                            if (text === "") {
                                event.currentTarget.blur();
                            } else {
                                setText("");
                            }
                        }
                    }}
                    placeholder={words.searchEntries.value}
                    ref={searchField}
                    value={text}
                />
                {searching ? (
                    <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums">
                        {matches === 1 ? words.oneMatch : words.matches({ count: String(matches) })}
                    </span>
                ) : null}
                {text === "" && searchOpen ? (
                    <kbd className="text-muted-foreground border-border rounded-app-xs text-app-micro border px-1.5 py-0.5 font-mono pointer-coarse:hidden">
                        /
                    </kbd>
                ) : null}
                {text !== "" && (
                    <Button
                        aria-label={labels.clear.value}
                        className="size-7 shrink-0"
                        onClick={() => {
                            setText("");
                            searchField.current?.focus();
                        }}
                        size="icon-sm"
                        type="button"
                        variant="ghost"
                    >
                        <HugeiconsIcon icon={Cancel01Icon} size={14} strokeWidth={2} />
                    </Button>
                )}
            </div>
            <Popover onOpenChange={setFiltersOpen} open={filtersOpen}>
                <PopoverTrigger
                    className={cn(FILTER_BUTTON, searchOpen && "max-md:hidden")}
                    aria-controls="ledger-filters"
                    aria-expanded={filtersOpen}
                    type="button"
                >
                    <HugeiconsIcon icon={SlidersHorizontalIcon} size={15} strokeWidth={2} />
                    <span>{views.filters}</span>
                    {activeFilters > 0 ? <span className="font-mono tabular-nums">{activeFilters}</span> : null}
                    <HugeiconsIcon
                        aria-hidden
                        className="text-muted-foreground shrink-0"
                        icon={ArrowDown01Icon}
                        size={13}
                        strokeWidth={2}
                    />
                </PopoverTrigger>
                <PopoverContent
                    align="start"
                    className="w-[min(22rem,calc(100vw-2rem))] p-3"
                    collisionPadding={16}
                    sideOffset={6}
                >
                    {renderFilters(() => setFiltersOpen(false))}
                </PopoverContent>
            </Popover>
            <span
                aria-hidden
                className={cn("bg-border mx-1 h-4 w-px shrink-0", searchOpen ? "hidden" : "hidden max-md:block")}
            />
            <div className={cn("flex shrink-0 items-center", searchOpen && "max-md:hidden")}>
                <SortMenu byMerchant={byMerchant} query={query} setSearch={setSearch} />
            </div>
        </div>
    );
}
