import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import SidebarLeftIcon from "@hugeicons/core-free-icons/SidebarLeftIcon";
import Store01Icon from "@hugeicons/core-free-icons/Store01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useOnMount } from "@outlayr/shared/lifecycle";
import { useHotkey } from "@tanstack/react-hotkeys";
import { useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";
import { useIntlayer, useLocale } from "react-intlayer";

import {
    DashboardIcon,
    TransactionsIcon,
    AccountsIcon,
    InsightsIcon,
    BudgetsIcon,
    GoalsIcon,
    RecurringIcon,
    DebtsIcon,
    InstallmentsIcon,
    ImportIcon,
    RulesIcon,
} from "#nav-icons";
import { useAccountFlows } from "@/components/dashboard/accounts/flows";
import { catalogOf } from "@/components/dashboard/home/catalog";
import { categoryTone, titled, useDateFormat } from "@/components/dashboard/home/format";
import { accountBalances } from "@/components/dashboard/home/model";
import { SECTIONS } from "@/components/dashboard/insights/shell/sections";
import { SECTION_IDS, SECTION_META } from "@/components/dashboard/settings/directory";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useQuickExpense, QuickExpenseReview } from "@/components/dashboard/transactions/quick-expense";
import { AccountTile, MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import {
    Command,
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandGroupLabel,
    CommandInput,
    CommandItem,
    CommandList,
    CommandMark,
    CommandShortcut,
} from "@/components/ui/command";
import { Kbd, KbdGroup } from "@/components/ui/kbd";
import { useSidebarOptional } from "@/components/ui/sidebar";
import { openAccounts, shownOf } from "@/lib/dashboard-series-ledger";
import type { Ledger, LedgerRow } from "@/lib/dashboard-series-ledger";
import { periodOf } from "@/lib/dashboard-series-period";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { viewTransition } from "@/lib/motion";
import { photoSrc } from "@/lib/photo-src";

import { usePaletteClaim } from "./palette-claim";
import { setPaletteOpen, usePaletteOpen } from "./palette-open";

const ROW = "min-h-9 gap-2.5 px-2 py-1.5";
const ENTRY_LIMIT = 5;
const GROUP_LIMIT = 3;

const stagger = (index: number): CSSProperties & { "--i": number } => ({ "--i": index });

const itemIcon = (icon: IconSvgElement) => (
    <span className="bg-app-fill text-muted-foreground rounded-app-xs flex size-6 shrink-0 items-center justify-center">
        <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
    </span>
);

interface Found {
    accounts: { id: string; name: string }[];
    categories: { color: string; count: number; id: string; name: string }[];
    entries: { details: string; name: string; row: LedgerRow }[];
    merchants: { count: number; name: string }[];
}

export function paletteResults(
    ledger: Ledger,
    needle: string,
    names: { category: (id: string) => string; details: (id: string) => string }
): Found {
    const has = (text: string) => text.toLocaleLowerCase().includes(needle);
    const entries: Found["entries"] = [];
    const merchants = new Map<string, Found["merchants"][number]>();
    const categoryCounts = new Map<string, number>();
    for (let index = ledger.rows.length - 1; index >= 0; index -= 1) {
        const row = ledger.rows[index];
        if (!row || row.feeFor !== null) {
            continue;
        }
        categoryCounts.set(row.topId, (categoryCounts.get(row.topId) ?? 0) + 1);
        const name = row.note.trim() || names.category(row.topId);
        const details = names.details(row.id);
        if (entries.length < ENTRY_LIMIT && (has(name) || has(details))) {
            entries.push({ details: has(name) ? "" : details, name, row });
        }
        const merchant = row.note.trim();
        if (merchant !== "" && has(merchant)) {
            const key = merchant.toLocaleLowerCase();
            const seen = merchants.get(key) ?? { count: 0, name: merchant };
            merchants.set(key, { ...seen, count: seen.count + 1 });
        }
    }
    const categories = [...ledger.categories.values()]
        .filter((category) => has(names.category(category.id)))
        .slice(0, GROUP_LIMIT)
        .map((category) => ({
            color: category.color,
            count: categoryCounts.get(category.id) ?? 0,
            id: category.id,
            name: names.category(category.id),
        }));
    const accounts = openAccounts(ledger.books)
        .filter((row) => has(row.name))
        .slice(0, GROUP_LIMIT)
        .map((row) => ({ id: row.localId, name: row.name }));
    return { accounts, categories, entries, merchants: [...merchants.values()].slice(0, GROUP_LIMIT) };
}

function Figures({ children }: { children: ReactNode }) {
    return <span className="dash-figure flex shrink-0 items-center gap-3">{children}</span>;
}

interface PaletteAction {
    icon: IconSvgElement;
    label: string;
    run: () => void;
    shortcut?: string;
    value: string;
}

const actionRow = ({ icon, label, run, shortcut, value }: PaletteAction) => (
    <CommandItem key={value} onSelect={run} value={value}>
        <HugeiconsIcon className="text-muted-foreground shrink-0" icon={icon} size={18} strokeWidth={1.6} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
        {shortcut ? <CommandShortcut>{shortcut}</CommandShortcut> : null}
    </CommandItem>
);

const lastSearch = new WeakMap<Ledger, { found: Found; key: string }>();

// The compiler keys this component on `search`, so the urgent render of every keystroke reaches here with the
// old deferred needle; remembering the last search per ledger keeps that render from scanning every row.
function paletteSearch(ledger: Ledger, needle: string, locale: string) {
    const key = `${locale}\u0000${needle}`;
    const last = lastSearch.get(ledger);
    if (last?.key === key) {
        return last.found;
    }
    const found = paletteResults(ledger, needle, {
        category: (id) => {
            const name = ledger.categories.get(id)?.name;
            return name ? titled(name, locale) : "";
        },
        details: (id) => catalogOf(ledger).transaction(id)?.details ?? "",
    });
    lastSearch.set(ledger, { found, key });
    return found;
}

const paletteAccountsOf = new WeakMap<Ledger, ReturnType<typeof buildPaletteAccounts>>();

function paletteAccounts(ledger: Ledger) {
    const known = paletteAccountsOf.get(ledger);
    if (known) {
        return known;
    }
    const built = buildPaletteAccounts(ledger);
    paletteAccountsOf.set(ledger, built);
    return built;
}

function buildPaletteAccounts(ledger: Ledger) {
    const { accounts } = accountBalances(ledger, periodOf(ledger.today.slice(0, 7), ledger.firstDayOfMonth), true, []);
    const balances = new Map(accounts.map((row) => [row.id, row.balance]));
    const books = new Map(ledger.books.accounts.map((row) => [row.localId, row]));
    return openAccounts(ledger.books).map((row) => ({
        balance: balances.get(row.localId) ?? 0,
        books: books.get(row.localId),
        id: row.localId,
        name: row.name,
    }));
}

/** Inside the palette's hotkey scope, which pauses the page's keys while it is open. */
function CloseKey({ onClose }: { onClose: () => void }) {
    useHotkey("Mod+K", onClose);
    return null;
}

export function CommandPalette() {
    const wanted = usePaletteOpen();
    // It first mounts already wanted, and Base UI skips the entrance of a dialog that mounts open.
    const [mounted, setMounted] = useState(false);
    useOnMount(() => {
        setMounted(true);
    });
    const open = wanted && mounted;
    const claim = usePaletteClaim();
    const [search, setSearch] = useState("");
    const [selection, setSelection] = useState<string | null>(null);
    const draft = useQuickExpense(search);
    const input = useRef<HTMLInputElement>(null);
    const review = useRef<HTMLDivElement>(null);
    const [firstRows, setFirstRows] = useState<string[] | null>(null);
    const query = useDeferredValue(search);
    const { ledger } = useDashboard();
    const flows = useAccountFlows();
    const navigate = useNavigate();
    const sidebar = useSidebarOptional();
    const { locale } = useLocale();
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const amountOf = (row: LedgerRow) => {
        const shown = shownOf(ledger, row);
        return money(row.income ? shown.amount : -shown.amount, shown.currency);
    };
    const { add, account, nav } = useIntlayer("dashboard");
    const { palette: copy } = useIntlayer("dashboard-shell");
    const needle = query.trim().toLocaleLowerCase();
    const { tabs } = useIntlayer("dashboard-insights-bar");
    const { sections } = useIntlayer("dashboard-settings");
    const pages = [
        { icon: DashboardIcon, label: nav.dashboard.value, to: "/" },
        { icon: TransactionsIcon, label: nav.transactions.value, to: "/transactions" },
        { icon: AccountsIcon, label: nav.accounts.value, to: "/accounts" },
        { icon: InsightsIcon, label: nav.insights.value, to: "/insights" },
        { icon: BudgetsIcon, label: nav.budgets.value, to: "/budgets" },
        { icon: GoalsIcon, label: nav.goals.value, to: "/goals" },
        { icon: RecurringIcon, label: nav.recurring.value, to: "/recurring" },
        { icon: DebtsIcon, label: nav.debts.value, to: "/debts" },
        { icon: InstallmentsIcon, label: nav.installments.value, to: "/installments" },
        { icon: ImportIcon, label: nav.import.value, to: "/import" },
        { icon: RulesIcon, label: nav.rules.value, to: "/rules" },
        { icon: Settings02Icon, label: account.settings.value, to: "/settings" },
    ] as const;
    const pageNeedle = search.trim().toLocaleLowerCase();
    const destinations =
        pageNeedle === ""
            ? pages
            : [
                  ...pages,
                  ...SECTIONS.filter(
                      ({ id }) => id !== "overview" || !nav.insights.value.toLocaleLowerCase().includes(pageNeedle)
                  ).map(({ id, to }) => ({ icon: InsightsIcon, label: tabs[id].value, to })),
                  ...SECTION_IDS.map((id) => ({ ...SECTION_META[id], label: sections[id].value })),
              ].filter(({ label }) => label.toLocaleLowerCase().includes(pageNeedle));
    const found = needle === "" || draft ? null : paletteSearch(ledger, needle, locale);
    const hits = found
        ? [
              ...found.entries.map(({ row }) => `entry-${row.id}`),
              ...found.merchants.map(({ name }) => `merchant-${name}`),
              ...found.categories.map(({ id }) => `category-${id}`),
              ...found.accounts.map(({ id }) => `account-${id}`),
          ]
        : [];
    if (open && found !== null && firstRows === null) {
        setFirstRows(hits.slice(0, 8));
    }
    const rise = (key: string) => {
        const index = firstRows?.indexOf(key) ?? -1;
        return index === -1 ? { className: ROW } : { className: `${ROW} app-row-in`, style: stagger(index) };
    };
    const count = hits.length;
    const accountName = (id: string | null) =>
        id === null ? "" : (ledger.books.accounts.find((each) => each.localId === id)?.name ?? "");
    const close = () => {
        setFirstRows(null);
        setSelection(null);
        setPaletteOpen(false);
        setSearch("");
    };
    const openPalette = () => {
        setFirstRows(null);
        setPaletteOpen(true);
    };
    const seeAll = (text: string) => {
        close();
        void navigate({ search: (prev) => ({ accounts: prev.accounts, q: text.trim() }), to: "/transactions" });
    };
    const addEntry = (note?: string) => {
        close();
        flows.open({ kind: "entry", note });
    };
    const actions: PaletteAction[] = [
        { icon: Add01Icon, label: add.entry.value, run: () => addEntry(), shortcut: "↵", value: "action-add-entry" },
        {
            icon: ArrowDataTransferHorizontalIcon,
            label: copy.addTransfer.value,
            run: () => {
                close();
                flows.open({ kind: "transfer" });
            },
            value: "action-transfer",
        },
        ...(sidebar
            ? [
                  {
                      icon: SidebarLeftIcon,
                      label: nav.collapse.value,
                      run: () => {
                          close();
                          sidebar.toggleSidebar();
                      },
                      shortcut: "⌘B",
                      value: "action-toggle-sidebar",
                  },
              ]
            : []),
    ];
    const jumps: PaletteAction[] = destinations.map(({ icon, label, to }) => ({
        icon,
        label,
        run: () => {
            close();
            void navigate({ to });
        },
        value: `nav-${to}`,
    }));
    const defaultAccounts = needle === "" ? paletteAccounts(ledger) : [];
    const shown = pageNeedle
        ? [...jumps.map(({ value }) => value), ...hits]
        : [
              ...(claim.entry?.actions.map(({ key }) => `entry-action-${key}`) ?? []),
              ...actions.map(({ value }) => value),
              ...jumps.map(({ value }) => value),
              ...defaultAccounts.map(({ id }) => `default-account-${id}`),
          ];
    const options = draft ? [] : shown;
    // Ledger results land a render after the text, so the highlight is ours: the row moved to, else the first drawn.
    const active = selection !== null && options.includes(selection) ? selection : (options[0] ?? null);
    return (
        <CommandDialog
            className="app-shell ph-no-capture top-[min(8.5rem,12dvh)] max-h-[84dvh] overflow-y-auto"
            description={copy.placeholder.value}
            onOpenChange={(next) => {
                if (!next) {
                    close();
                    return;
                }
                openPalette();
            }}
            open={open}
            title={copy.label.value}
        >
            <CloseKey onClose={close} />
            <Command
                className="h-auto"
                filter={false}
                onQueryChange={(text) => {
                    setSelection(null);
                    setSearch(text);
                }}
                // The kit also proposes a row when the text changes, picked among the rows of the search before.
                onValueChange={(value, { reason }) => {
                    if (reason === "list-navigation" || reason === "item-hover") {
                        setSelection(value);
                    }
                }}
                query={search}
                value={active}
            >
                <CommandInput
                    aria-label={copy.label.value}
                    onEscape={close}
                    onKeyDown={(event) => {
                        if (event.key !== "Enter" || event.nativeEvent.isComposing) {
                            return;
                        }
                        if (draft) {
                            event.preventDefault();
                            review.current?.querySelector<HTMLElement>("button:enabled, input:enabled")?.focus();
                            return;
                        }
                        // Page matches update synchronously, while the ledger scan can be a keystroke behind.
                        if (query !== search && !active?.startsWith("nav-")) {
                            event.preventDefault();
                        }
                    }}
                    placeholder={copy.placeholder.value}
                    ref={input}
                >
                    <Kbd className="max-sm:hidden pointer-coarse:hidden">Esc</Kbd>
                </CommandInput>
                <CommandList className={draft ? "hidden" : "max-h-[min(31rem,62dvh)] empty:hidden"}>
                    {!draft && !pageNeedle ? (
                        <>
                            {claim.entry ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{claim.entry.title}</CommandGroupLabel>
                                    {claim.entry.actions.map((entryAction) => (
                                        <CommandItem
                                            className={
                                                entryAction.destructive
                                                    ? "text-app-spend data-highlighted:text-app-spend"
                                                    : undefined
                                            }
                                            key={entryAction.key}
                                            onSelect={() => {
                                                close();
                                                entryAction.onSelect();
                                            }}
                                            value={`entry-action-${entryAction.key}`}
                                        >
                                            <HugeiconsIcon
                                                className="shrink-0"
                                                icon={entryAction.icon}
                                                size={18}
                                                strokeWidth={1.6}
                                            />
                                            <span className="min-w-0 flex-1 truncate">{entryAction.label}</span>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ) : null}
                            <CommandGroup>
                                <CommandGroupLabel>{copy.actions}</CommandGroupLabel>
                                {actions.map(actionRow)}
                            </CommandGroup>
                            <CommandGroup>
                                <CommandGroupLabel>{copy.goTo}</CommandGroupLabel>
                                <div className="grid grid-flow-col grid-cols-2 grid-rows-6">{jumps.map(actionRow)}</div>
                            </CommandGroup>
                            {defaultAccounts.length > 0 ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{nav.accounts}</CommandGroupLabel>
                                    {defaultAccounts.map((row) => (
                                        <CommandItem
                                            key={row.id}
                                            onSelect={() => {
                                                close();
                                                void navigate({
                                                    params: { accountId: row.id },
                                                    to: "/accounts/$accountId",
                                                    viewTransition: viewTransition("push-left"),
                                                });
                                            }}
                                            value={`default-account-${row.id}`}
                                        >
                                            {row.books ? (
                                                <AccountTile account={accountLook(row.books)} size="md" />
                                            ) : null}
                                            <span className="min-w-0 flex-1 truncate">{row.name}</span>
                                            <CommandShortcut className="dash-figure text-muted-foreground text-app-label">
                                                {money(row.balance, ledger.currency)}
                                            </CommandShortcut>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ) : null}
                        </>
                    ) : null}
                    {!draft && pageNeedle && jumps.length > 0 ? (
                        <CommandGroup>
                            <CommandGroupLabel>{copy.goTo}</CommandGroupLabel>
                            {jumps.map(actionRow)}
                        </CommandGroup>
                    ) : null}
                    {found === null || !pageNeedle ? null : (
                        <>
                            {found.entries.length > 0 ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{copy.entries}</CommandGroupLabel>
                                    {found.entries.map(({ details, name, row }) => (
                                        <CommandItem
                                            {...rise(`entry-${row.id}`)}
                                            key={row.id}
                                            onSelect={() => {
                                                close();
                                                void navigate({
                                                    search: (prev) => ({ accounts: prev.accounts, entry: row.id }),
                                                    to: "/transactions",
                                                    viewTransition: viewTransition("push-left"),
                                                });
                                            }}
                                            value={`entry-${row.id}`}
                                        >
                                            <MerchantTile
                                                imageUrl={photoSrc(catalogOf(ledger).transaction(row.id)?.imageKey)}
                                                name={name}
                                                size="md"
                                            />
                                            <span className="flex min-w-0 flex-1 flex-col">
                                                <span className="min-w-0 wrap-anywhere">
                                                    <CommandMark query={needle} text={name} />
                                                </span>
                                                <span className="text-muted-foreground text-app-caption block min-w-0 wrap-anywhere">
                                                    {details === "" ? (
                                                        <CommandMark
                                                            query={needle}
                                                            text={ledger.categories.get(row.topId)?.name ?? ""}
                                                        />
                                                    ) : (
                                                        <>
                                                            {copy.note} <CommandMark query={needle} text={details} />
                                                        </>
                                                    )}
                                                    {accountName(row.accountId) === ""
                                                        ? null
                                                        : ` · ${accountName(row.accountId)}`}
                                                    {` · ${date.day(row.day)}`}
                                                </span>
                                            </span>
                                            <Figures>
                                                <span className={row.income ? "text-app-income" : "text-app-spend"}>
                                                    {amountOf(row)}
                                                </span>
                                            </Figures>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ) : null}
                            {found.merchants.length > 0 ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{copy.merchants}</CommandGroupLabel>
                                    {found.merchants.map((merchant) => (
                                        <CommandItem
                                            {...rise(`merchant-${merchant.name}`)}
                                            key={merchant.name}
                                            onSelect={() => {
                                                close();
                                                void navigate({
                                                    search: (prev) => ({ accounts: prev.accounts, q: merchant.name }),
                                                    to: "/transactions",
                                                });
                                            }}
                                            value={`merchant-${merchant.name}`}
                                        >
                                            {itemIcon(Store01Icon)}
                                            <span className="min-w-0 flex-1 truncate">
                                                <CommandMark query={needle} text={merchant.name} />
                                            </span>
                                            <Figures>
                                                <span className="text-muted-foreground text-app-caption">
                                                    {merchant.count === 1
                                                        ? copy.entryOne
                                                        : copy.entryCount({ count: merchant.count })}
                                                </span>
                                            </Figures>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ) : null}
                            {found.categories.length > 0 ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{copy.categories}</CommandGroupLabel>
                                    {found.categories.map((category) => (
                                        <CommandItem
                                            {...rise(`category-${category.id}`)}
                                            key={category.id}
                                            onSelect={() => {
                                                close();
                                                void navigate({
                                                    search: (prev) => ({
                                                        accounts: prev.accounts,
                                                        category: category.id,
                                                    }),
                                                    to: "/transactions",
                                                });
                                            }}
                                            value={`category-${category.id}`}
                                        >
                                            <span className="flex size-6 shrink-0 items-center justify-center">
                                                <span
                                                    className="size-2 rounded-full bg-(--pu-color)"
                                                    style={categoryTone(category.color)}
                                                />
                                            </span>
                                            <span className="min-w-0 flex-1 truncate">
                                                <CommandMark query={needle} text={category.name} />
                                            </span>
                                            <Figures>
                                                <span className="text-muted-foreground text-app-caption">
                                                    {category.count === 1
                                                        ? copy.entryOne
                                                        : copy.entryCount({ count: category.count })}
                                                </span>
                                            </Figures>
                                        </CommandItem>
                                    ))}
                                </CommandGroup>
                            ) : null}
                            {found.accounts.length > 0 ? (
                                <CommandGroup>
                                    <CommandGroupLabel>{nav.accounts}</CommandGroupLabel>
                                    {found.accounts.map((row) => {
                                        const books = ledger.books.accounts.find((each) => each.localId === row.id);
                                        return (
                                            <CommandItem
                                                {...rise(`account-${row.id}`)}
                                                key={row.id}
                                                onSelect={() => {
                                                    close();
                                                    void navigate({
                                                        params: { accountId: row.id },
                                                        to: "/accounts/$accountId",
                                                        viewTransition: viewTransition("push-left"),
                                                    });
                                                }}
                                                value={`account-${row.id}`}
                                            >
                                                {books ? <AccountTile account={accountLook(books)} size="md" /> : null}
                                                <span className="min-w-0 flex-1 truncate">
                                                    <CommandMark query={needle} text={row.name} />
                                                </span>
                                            </CommandItem>
                                        );
                                    })}
                                </CommandGroup>
                            ) : null}
                        </>
                    )}
                </CommandList>
                <CommandEmpty className="flex flex-col items-center gap-1 px-2 py-12 text-center empty:hidden">
                    {() =>
                        // Ours to time: results land a render behind, so a list with no rows is not yet "no match".
                        found !== null && pageNeedle !== "" && count === 0 && destinations.length === 0 ? (
                            <>
                                <span className="bg-app-fill text-muted-foreground rounded-app-md mb-2 flex size-10 items-center justify-center">
                                    <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.5} />
                                </span>
                                <span className="text-app-label text-foreground font-semibold">{copy.noMatches}</span>
                                <span className="text-app-caption text-muted-foreground">
                                    {copy.noEntry({ query: query.trim() })}
                                </span>
                                <Button
                                    className="mt-3"
                                    onClick={() => addEntry(query.trim())}
                                    type="button"
                                    variant="outline"
                                >
                                    <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
                                    {copy.addAs({ query: query.trim() })}
                                </Button>
                            </>
                        ) : null
                    }
                </CommandEmpty>
            </Command>
            {draft ? (
                <div ref={review} className="app-row-in motion-reduce:animate-none">
                    <div className="p-4">
                        <QuickExpenseReview
                            key={search}
                            inline
                            draft={draft}
                            onSaved={close}
                            onCancel={() => {
                                setSearch("");
                                input.current?.focus();
                            }}
                        />
                    </div>
                    <div className="border-app-rule border-t p-2">
                        <Button
                            type="button"
                            variant="ghost"
                            className="w-full justify-start"
                            onClick={() => seeAll(search)}
                        >
                            <HugeiconsIcon icon={Search01Icon} strokeWidth={1.5} />
                            <span className="truncate">{copy.findIn({ name: search.trim() })}</span>
                        </Button>
                    </div>
                </div>
            ) : (
                <div className="border-app-rule text-muted-foreground text-app-caption flex h-11 shrink-0 items-center gap-3 border-t px-4">
                    <span className="flex items-center gap-3 pointer-coarse:hidden">
                        <span className="flex items-center gap-1.5">
                            <KbdGroup>
                                <Kbd className="px-1">↑</Kbd>
                                <Kbd className="px-1">↓</Kbd>
                            </KbdGroup>
                            {copy.move}
                        </span>
                        <span className="flex items-center gap-1.5">
                            <Kbd className="px-1">↵</Kbd>
                            {copy.open}
                        </span>
                    </span>
                    {count > 0 ? (
                        <button
                            className="text-muted-foreground hover:text-app-ink text-app-caption ms-auto cursor-pointer transition-colors"
                            onClick={() => seeAll(query)}
                            type="button"
                        >
                            {copy.seeAllIn({ count })}
                        </button>
                    ) : null}
                </div>
            )}
        </CommandDialog>
    );
}
