import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Cancel01Icon from "@hugeicons/core-free-icons/Cancel01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { Badge } from "panelui-web/badge";
import { Button } from "panelui-web/button";
import { Chip } from "panelui-web/chip";
import { Input } from "panelui-web/input";
import { Menu } from "panelui-web/menu";
import { Sheet } from "panelui-web/sheet";
import { createContext, useContext, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import type { Dashboard } from "@/components/dashboard/shell/dashboard";
import { toggledAccounts } from "@/components/dashboard/shell/filters";
import { CHIP } from "@/components/dashboard/shell/top-bar";
import { AccountTile } from "@/components/ledger/tiles";
import { Checkbox } from "@/components/ui/checkbox";
import { MenuContent } from "@/components/ui/menu-content";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { PopoverAnchor } from "@/components/ui/popover";
import { Separator } from "@/components/ui/separator";
import { SheetContent } from "@/components/ui/sheet-content";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";

import { useCategoryName } from "./format";
import { accountBalances, categoryChoices } from "./model";

type LiveAccount = Dashboard["ledger"]["books"]["accounts"][number];

interface CheckRowProps {
    children: ReactNode;
    figure: string;
    on: boolean;
    onToggle: () => void;
}

const InSheet = createContext(false);
const NO_CHECK = "[&>[data-slot=chip-check]]:hidden";
const SHEET_LABEL = "text-muted-foreground text-app-caption px-2 pt-1.5 pb-0.5";

const SHEET_ROW =
    "hover:bg-app-hover rounded-app-sm text-app-body flex min-h-11 w-full shrink-0 items-center gap-2 px-2 py-1.5";
function CheckRow({ children, figure, on, onToggle }: CheckRowProps) {
    const inSheet = useContext(InSheet);
    // A long unbroken name wraps anywhere and pushes the figure to its own line instead of clipping either.
    const content = (
        <span className="flex min-w-0 flex-1 flex-wrap items-baseline gap-x-2 gap-y-0.5 wrap-anywhere whitespace-normal">
            <span className="flex min-w-0 items-center gap-2">{children}</span>
            <span className="dash-figure text-muted-foreground text-app-label ms-auto text-end">{figure}</span>
        </span>
    );
    if (inSheet) {
        return (
            <label className={SHEET_ROW}>
                <Checkbox checked={on} onCheckedChange={onToggle} />
                {content}
            </label>
        );
    }
    return (
        <Menu.CheckboxItem checked={on} className="shrink-0" onCheckedChange={onToggle}>
            {content}
        </Menu.CheckboxItem>
    );
}

interface FilterMenuProps {
    children: (matches: (name: string) => boolean) => ReactNode;
    compact?: boolean;
    count: number;
    icon: IconSvgElement;
    label: ReactNode;
    onClear: () => void;
    searchLabel: string;
    width: string;
}

function useFilterSearch(searchLabel: string) {
    const [query, setQuery] = useState("");
    const needle = query.trim().toLocaleLowerCase();
    const matches = (name: string) => name.toLocaleLowerCase().includes(needle);
    const forget = (open: boolean) => {
        if (!open) {
            setQuery("");
        }
    };
    const search = (focus: boolean) => (
        <Input.Group className="mb-1.5 shrink-0">
            <Input.Addon>
                <HugeiconsIcon icon={Search01Icon} size={15} strokeWidth={2} />
            </Input.Addon>
            <Input
                aria-label={searchLabel}
                className="pointer-coarse:text-base"
                onChange={(event) => setQuery(event.target.value)}
                onKeyDown={(event) => {
                    // Typing stays in the field; the menu's typeahead would otherwise take each letter.
                    if (event.key !== "Escape" && event.key !== "ArrowDown" && event.key !== "ArrowUp") {
                        event.stopPropagation();
                    }
                }}
                placeholder={searchLabel}
                ref={(input) => {
                    if (focus) {
                        input?.focus();
                    }
                }}
                value={query}
            />
        </Input.Group>
    );
    return { forget, matches, search };
}

export function FilterMenu({
    children,
    compact = false,
    count,
    icon,
    label,
    onClear,
    searchLabel,
    width,
}: FilterMenuProps) {
    const { filters: copy } = useIntlayer("dashboard");
    const { forget, matches, search } = useFilterSearch(searchLabel);
    const chip = (
        <>
            <HugeiconsIcon icon={count > 0 ? icon : Add01Icon} strokeWidth={1.5} />
            {label}
            {count > 0 ? (
                <Badge className="dash-figure ml-1.5" size="sm" variant="secondary">
                    {count}
                </Badge>
            ) : null}
        </>
    );
    return (
        <>
            <Menu onOpenChange={forget}>
                <Menu.Trigger
                    render={
                        <Chip
                            className={`${CHIP} max-lg:hidden ${NO_CHECK} ${compact ? "text-muted-foreground" : ""}`}
                            data-pressed={count > 0 ? "" : undefined}
                            pressed={count > 0}
                            size={compact ? "sm" : "lg"}
                        />
                    }
                >
                    {chip}
                </Menu.Trigger>
                <MenuContent className={width} sideOffset={8}>
                    {search(true)}
                    {children(matches)}
                    <Menu.Separator />
                    <Menu.Item closeOnClick={false} onClick={onClear}>
                        <HugeiconsIcon icon={Cancel01Icon} strokeWidth={2} />
                        {copy.clear}
                        <span className="dash-figure text-muted-foreground text-app-caption ml-auto">
                            {copy.selected({ count })}
                        </span>
                    </Menu.Item>
                </MenuContent>
            </Menu>
            <Sheet onOpenChange={forget}>
                <Sheet.Trigger
                    render={
                        <Chip
                            className={`${CHIP} lg:hidden ${NO_CHECK} ${compact ? "text-muted-foreground" : ""}`}
                            pressed={count > 0}
                            size={compact ? "sm" : "lg"}
                        />
                    }
                >
                    {chip}
                </Sheet.Trigger>
                <SheetContent bar={{ title: label }}>
                    <div className="px-4">{search(false)}</div>
                    <Sheet.Body className="px-2 [&_.dash-menu-list]:max-h-none [&_.dash-menu-list]:overflow-visible">
                        <InSheet value>{children(matches)}</InSheet>
                    </Sheet.Body>
                    <Sheet.Footer>
                        <Sheet.Close render={<Button size="lg" />}>{copy.done}</Sheet.Close>
                        <Button onClick={onClear} size="lg" variant="ghost">
                            {copy.clear}
                            {count > 0 ? (
                                <span className="dash-figure text-muted-foreground text-app-caption">{count}</span>
                            ) : null}
                        </Button>
                    </Sheet.Footer>
                </SheetContent>
            </Sheet>
        </>
    );
}

function AccountRows({
    accounts,
    matches,
    quiet,
}: {
    accounts: readonly LiveAccount[];
    matches: (name: string) => boolean;
    quiet: boolean;
}) {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const balances = new Map(
        accountBalances(ledger, filters.range, quiet, []).accounts.map((each) => [each.id, each.balance])
    );
    return (
        <div className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto">
            {accounts
                .filter((account) => matches(account.name))
                .map((account) => (
                    <CheckRow
                        figure={money(balances.get(account.localId) ?? 0, ledger.currency)}
                        key={account.localId}
                        on={filters.accounts.includes(account.localId)}
                        onToggle={() => setFilters({ accounts: toggledAccounts(filters.accounts, account.localId) })}
                    >
                        <AccountTile account={accountLook(account)} size="sm" />
                        <span>{account.name}</span>
                    </CheckRow>
                ))}
        </div>
    );
}

export function AccountMenu({ compact = false, quiet }: { compact?: boolean; quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { filters: copy } = useIntlayer("dashboard");
    const accounts = openAccounts(ledger.books);
    if (accounts.length < 2) {
        return null;
    }
    return (
        <FilterMenu
            compact={compact}
            count={filters.accounts.length}
            icon={CreditCardIcon}
            label={copy.accountsChip}
            onClear={() => setFilters({ accounts: [] })}
            searchLabel={copy.searchAccounts.value}
            width="w-80"
        >
            {(matches) => <AccountRows accounts={accounts} matches={matches} quiet={quiet} />}
        </FilterMenu>
    );
}

function CategoryRows({
    all,
    allLabel,
    recent,
    recentLabel,
}: {
    all: ReactNode[];
    allLabel: ReactNode;
    recent: ReactNode[];
    recentLabel: ReactNode;
}) {
    const inSheet = useContext(InSheet);
    const list = <div className="dash-menu-list flex max-h-72 flex-col gap-0.5 overflow-y-auto">{all}</div>;
    if (inSheet) {
        return (
            <>
                {recent.length > 0 ? (
                    <>
                        <div className={SHEET_LABEL}>{recentLabel}</div>
                        {recent}
                    </>
                ) : null}
                <div className={SHEET_LABEL}>{allLabel}</div>
                {list}
            </>
        );
    }
    return (
        <>
            {recent.length > 0 ? (
                <>
                    <Menu.Group>
                        <Menu.GroupLabel>{recentLabel}</Menu.GroupLabel>
                        {recent}
                    </Menu.Group>
                    <Menu.Separator />
                </>
            ) : null}
            <Menu.Group>
                <Menu.GroupLabel>{allLabel}</Menu.GroupLabel>
                {list}
            </Menu.Group>
        </>
    );
}

const SENTENCE_LINK =
    "text-app-ink decoration-app-rule hover:decoration-app-ink text-app-label inline cursor-pointer align-baseline border-0 bg-transparent p-0 underline decoration-1 underline-offset-[3px] transition-colors outline-none focus-visible:rounded-app-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-app-tint";
const SENTENCE_ROW =
    "hover:bg-app-hover rounded-app-sm text-app-label flex min-h-8.5 w-full shrink-0 items-center gap-2 px-2 py-1.5 text-start outline-none focus-visible:bg-app-hover wrap-anywhere whitespace-normal";

function Tick({ show }: { show: boolean }) {
    return show ? (
        <HugeiconsIcon className="text-app-ink ms-auto shrink-0" icon={Tick02Icon} size={15} strokeWidth={2} />
    ) : null;
}

export function AccountFilter({ anchor, quiet }: { anchor?: PopoverAnchor; quiet: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const { filters: copy } = useIntlayer("dashboard-home");
    const { filters: base } = useIntlayer("dashboard");
    const { forget, matches, search } = useFilterSearch(base.searchAccounts.value);
    const accounts = openAccounts(ledger.books);
    if (accounts.length < 2) {
        return null;
    }
    const balances = new Map(
        accountBalances(ledger, filters.range, quiet, []).accounts.map((each) => [each.id, each.balance])
    );
    let label: ReactNode = copy.allAccounts;
    if (filters.accounts.length === 1) {
        const only = ledger.accounts.get(filters.accounts[0] ?? "")?.name;
        label = only || copy.accountsCount({ count: 1 });
    } else if (filters.accounts.length > 0) {
        label = copy.accountsCount({ count: filters.accounts.length });
    }
    return (
        <Popover onOpenChange={forget}>
            <PopoverTrigger className={SENTENCE_LINK}>{label}</PopoverTrigger>
            <PopoverContent align="end" anchor={anchor} className="w-67 max-w-[calc(100vw-2rem)] p-1.5" sideOffset={6}>
                {search(false)}
                <div className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto">
                    <button
                        aria-pressed={filters.accounts.length === 0}
                        className={`${SENTENCE_ROW} ${filters.accounts.length === 0 ? "font-medium" : ""}`}
                        onClick={() => setFilters({ accounts: [] })}
                        type="button"
                    >
                        <span>{base.allAccounts}</span>
                        <Tick show={filters.accounts.length === 0} />
                    </button>
                    <Separator className="bg-app-rule" />
                    {accounts
                        .filter((account) => matches(account.name))
                        .map((account) => {
                            const on = filters.accounts.includes(account.localId);
                            return (
                                <button
                                    aria-pressed={on}
                                    className={SENTENCE_ROW}
                                    key={account.localId}
                                    onClick={() =>
                                        setFilters({ accounts: toggledAccounts(filters.accounts, account.localId) })
                                    }
                                    type="button"
                                >
                                    <AccountTile account={accountLook(account)} size="sm" />
                                    <span className={`min-w-0 flex-1 ${on ? "font-medium" : ""}`}>{account.name}</span>
                                    <span className="dash-figure text-app-muted text-app-caption">
                                        {money(balances.get(account.localId) ?? 0, ledger.currency)}
                                    </span>
                                    <Tick show={on} />
                                </button>
                            );
                        })}
                </div>
            </PopoverContent>
        </Popover>
    );
}

export function CategoryFilter({ anchor }: { anchor?: PopoverAnchor }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { money } = useDisplayFormat();
    const { filters: copy } = useIntlayer("dashboard-home");
    const { filters: base } = useIntlayer("dashboard");
    const { forget, matches, search } = useFilterSearch(base.searchCategories.value);
    const categoryName = useCategoryName();
    const choices = categoryChoices(ledger, filters.range, { accounts: filters.accounts }, filters.categories);
    const rows = [...choices.recent, ...choices.all].filter((each) => matches(categoryName(each)));
    const picked = filters.categories;
    let label: ReactNode = copy.allCategories;
    if (picked.length === 1) {
        const category = ledger.categories.get(picked[0] ?? "");
        label = category ? categoryName(category) : copy.allCategories;
    } else if (picked.length > 1) {
        label = copy.categoriesCount({ count: picked.length });
    }
    const toggle = (id: string) => {
        setFilters({
            categories: picked.includes(id) ? picked.filter((each) => each !== id) : [...picked, id],
        });
    };
    return (
        <Popover onOpenChange={forget}>
            <PopoverTrigger className={SENTENCE_LINK}>{label}</PopoverTrigger>
            <PopoverContent align="end" anchor={anchor} className="w-67 max-w-[calc(100vw-2rem)] p-1.5" sideOffset={6}>
                {search(false)}
                <div className="dash-menu-list flex max-h-80 flex-col gap-0.5 overflow-y-auto">
                    <button
                        aria-pressed={picked.length === 0}
                        className={`${SENTENCE_ROW} ${picked.length === 0 ? "font-medium" : ""}`}
                        onClick={() => setFilters({ categories: [] })}
                        type="button"
                    >
                        <span>{base.allCategories}</span>
                        <Tick show={picked.length === 0} />
                    </button>
                    <Separator className="bg-app-rule" />
                    {rows.map((category) => {
                        const on = picked.includes(category.id);
                        return (
                            <button
                                aria-pressed={on}
                                className={SENTENCE_ROW}
                                key={category.id}
                                onClick={() => toggle(category.id)}
                                type="button"
                            >
                                <span
                                    aria-hidden
                                    className="size-2 shrink-0 rounded-full"
                                    style={{ backgroundColor: category.color }}
                                />
                                <span className={`min-w-0 flex-1 ${on ? "font-medium" : ""}`}>
                                    {categoryName(category)}
                                </span>
                                <span className="dash-figure text-app-muted text-app-caption">
                                    {money(category.total, ledger.currency)}
                                </span>
                                <Tick show={on} />
                            </button>
                        );
                    })}
                </div>
            </PopoverContent>
        </Popover>
    );
}

export function CategoryMenu({ compact = false }: { compact?: boolean }) {
    const { filters, ledger, setFilters } = useDashboard();
    const { filters: copy } = useIntlayer("dashboard");
    const categoryName = useCategoryName();
    const { money } = useDisplayFormat();
    const choices = categoryChoices(ledger, filters.range, { accounts: filters.accounts }, filters.categories);
    const row = (each: (typeof choices.all)[number]) => {
        const on = filters.categories.includes(each.id);
        return (
            <CheckRow
                figure={money(each.total, ledger.currency)}
                key={each.id}
                on={on}
                onToggle={() =>
                    setFilters({
                        categories: on
                            ? filters.categories.filter((id) => id !== each.id)
                            : [...filters.categories, each.id],
                    })
                }
            >
                <u aria-hidden className="size-2 shrink-0 rounded-full" style={{ backgroundColor: each.color }} />
                <span>{categoryName(each)}</span>
            </CheckRow>
        );
    };
    return (
        <FilterMenu
            compact={compact}
            count={filters.categories.length}
            icon={Tag01Icon}
            label={copy.categoryChip}
            onClear={() => setFilters({ categories: [] })}
            searchLabel={copy.searchCategories.value}
            width="w-75"
        >
            {(matches) => {
                const recent = choices.recent.filter((each) => matches(categoryName(each)));
                const all = choices.all.filter((each) => matches(categoryName(each)));
                return (
                    <CategoryRows
                        all={all.map(row)}
                        recent={recent.map(row)}
                        recentLabel={copy.recent}
                        allLabel={copy.allCategories}
                    />
                );
            }}
        </FilterMenu>
    );
}
