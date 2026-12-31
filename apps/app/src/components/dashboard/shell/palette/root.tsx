import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import ArrowDataTransferHorizontalIcon from "@hugeicons/core-free-icons/ArrowDataTransferHorizontalIcon";
import BankIcon from "@hugeicons/core-free-icons/BankIcon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import Settings02Icon from "@hugeicons/core-free-icons/Settings02Icon";
import SidebarLeftIcon from "@hugeicons/core-free-icons/SidebarLeftIcon";
import Store01Icon from "@hugeicons/core-free-icons/Store01Icon";
import Sun03Icon from "@hugeicons/core-free-icons/Sun03Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { accountLook } from "@outlayr/money/ledger-log";
import { useNavigate } from "@tanstack/react-router";
import { useDeferredValue, useState } from "react";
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
import { categoryTone, useDateFormat } from "@/components/dashboard/home/format";
import { SECTIONS } from "@/components/dashboard/insights/shell/sections";
import { SECTION_IDS, SECTION_META } from "@/components/dashboard/settings/directory";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { AccountTile, MerchantTile } from "@/components/ledger/tiles";
import { Button } from "@/components/ui/button";
import { CommandMark, CommandShortcut } from "@/components/ui/command";
import { useSidebarOptional } from "@/components/ui/sidebar";
import { shownOf } from "@/lib/dashboard-series-ledger";
import type { LedgerRow } from "@/lib/dashboard-series-ledger";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { photoSrc } from "@/lib/photo-src";

import { usePaletteClaim } from "../palette-claim";
import { paletteAccounts } from "./accounts";
import { useEntryRows } from "./entry";
import { useJobRows } from "./jobs";
import { matching, PaletteList, rowIcon } from "./list";
import type { PaletteGroup, PaletteRow } from "./list";
import { usePalette } from "./pages";
import { paletteSearch } from "./search";

const RESULT = "gap-2.5 px-2";

const stagger = (index: number): CSSProperties & { "--i": number } => ({ "--i": index });

const tile = (icon: IconSvgElement) => (
    <span className="bg-app-fill text-muted-foreground rounded-app-xs flex size-6 shrink-0 items-center justify-center">
        <HugeiconsIcon icon={icon} size={14} strokeWidth={1.5} />
    </span>
);

const Count = ({ children }: { children: ReactNode }) => (
    <span className="dash-figure text-muted-foreground text-app-caption shrink-0">{children}</span>
);

export function RootPage() {
    const { close, leave, page, query: typed } = usePalette();
    const claim = usePaletteClaim();
    const { ledger } = useDashboard();
    const flows = useAccountFlows();
    const navigate = useNavigate();
    const sidebar = useSidebarOptional();
    const { locale } = useLocale();
    const date = useDateFormat();
    const { money } = useDisplayFormat();
    const { exportRow, syncRow } = useJobRows();
    const entryRows = useEntryRows();
    const words = useIntlayer("dashboard-ledger");
    const { add, account, nav } = useIntlayer("dashboard");
    const { palette: copy } = useIntlayer("dashboard-shell");
    const more = useIntlayer("dashboard-palette");
    const { tabs } = useIntlayer("dashboard-insights-bar");
    const { appearance, sections } = useIntlayer("dashboard-settings");
    // The ledger scan can be a keystroke behind. The pages and commands never are.
    const query = useDeferredValue(typed);
    const needle = query.trim().toLocaleLowerCase();
    const pageNeedle = typed.trim().toLocaleLowerCase();
    const [firstRows, setFirstRows] = useState<string[] | null>(query === "" ? null : []);

    const addEntry = (note?: string) => {
        close();
        flows.open({ kind: "entry", note });
    };
    const actions: PaletteRow[] = [
        {
            aside: <CommandShortcut>↵</CommandShortcut>,
            icon: rowIcon(Add01Icon),
            label: add.entry.value,
            run: () => addEntry(),
            value: "action-add-entry",
        },
        {
            icon: rowIcon(ArrowDataTransferHorizontalIcon),
            label: copy.addTransfer.value,
            run: () => {
                close();
                flows.open({ kind: "transfer" });
            },
            value: "action-transfer",
        },
        ...(sidebar?.isMobile
            ? [
                  {
                      aside: <CommandShortcut>⌘B</CommandShortcut>,
                      icon: rowIcon(SidebarLeftIcon),
                      label: nav.collapse.value,
                      run: () => {
                          close();
                          sidebar.toggleSidebar();
                      },
                      value: "action-toggle-sidebar",
                  },
              ]
            : []),
    ];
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
    ] as const;
    const settings: PaletteRow = {
        icon: rowIcon(Settings02Icon),
        label: account.settings.value,
        page: "settings",
        value: "nav-/settings",
    };
    const jump = ({ icon, label, to }: Pick<(typeof pages)[number], "icon"> & { label: string; to: string }) => ({
        icon: rowIcon(icon),
        label,
        run: () => {
            leave(() => {
                void navigate({ to });
            });
        },
        value: `nav-${to}`,
        verb: "go" as const,
    });
    const has = (text: string) => text.toLocaleLowerCase().includes(pageNeedle);
    const jumps: PaletteRow[] =
        pageNeedle === ""
            ? [...pages.map(jump), settings]
            : [
                  ...pages.map(jump),
                  settings,
                  ...SECTIONS.filter(({ id }) => id !== "overview" || !has(nav.insights.value)).map(({ id, to }) =>
                      jump({ icon: InsightsIcon, label: tabs[id].value, to })
                  ),
                  ...SECTION_IDS.map((id) => jump({ ...SECTION_META[id], label: sections[id].value })),
              ].filter(({ label }) => has(label));

    const found = needle === "" || pageNeedle === "" ? null : paletteSearch(ledger, needle, locale);
    const hits = found
        ? [
              ...found.entries.map(({ row }) => `entry-${row.id}`),
              ...found.merchants.map(({ name }) => `merchant-${name}`),
              ...found.categories.map(({ id }) => `category-${id}`),
              ...found.accounts.map(({ id }) => `account-${id}`),
          ]
        : [];
    // Only the first results rise in. Those that follow each key would never settle.
    if (found !== null && firstRows === null) {
        setFirstRows(hits.slice(0, 8));
    }
    const result = (value: string) => {
        const index = firstRows?.indexOf(value) ?? -1;
        return {
            held: query !== typed,
            value,
            ...(index === -1 ? { className: RESULT } : { className: `${RESULT} app-row-in`, style: stagger(index) }),
        };
    };
    const accountName = (id: string | null) =>
        id === null ? "" : (ledger.books.accounts.find((each) => each.localId === id)?.name ?? "");
    const amountOf = (row: LedgerRow) => {
        const shown = shownOf(ledger, row);
        return money(row.income ? shown.amount : -shown.amount, shown.currency);
    };
    const countOf = (count: number) => <Count>{count === 1 ? copy.entryOne : copy.entryCount({ count })}</Count>;
    const accounts = paletteAccounts(ledger);

    const idle = (): PaletteGroup[] => [
        ...(claim.entry
            ? [{ heading: words.selection.thisEntry, key: "entry", rows: entryRows.rows(claim.entry.row) }]
            : []),
        { heading: copy.actions, key: "actions", rows: actions },
        { columns: true, heading: copy.goTo, key: "pages", rows: jumps },
        {
            heading: nav.accounts,
            key: "accounts",
            rows: accounts.map((row) => ({
                aside: (
                    <CommandShortcut className="dash-figure text-muted-foreground text-app-label">
                        {money(row.balance, ledger.currency)}
                    </CommandShortcut>
                ),
                icon: <AccountTile account={accountLook(row.books)} size="md" />,
                label: row.name,
                page: `account:${row.id}` as const,
                value: `default-account-${row.id}`,
            })),
        },
    ];
    const results = (): PaletteGroup[] => [
        { heading: copy.goTo, key: "pages", rows: jumps },
        ...matching(
            [
                {
                    heading: copy.actions,
                    key: "actions",
                    rows: [
                        ...actions,
                        {
                            icon: rowIcon(BankIcon),
                            label: more.connectBank.value,
                            page: "banks",
                            value: "action-connect-bank",
                        },
                        {
                            icon: rowIcon(Sun03Icon),
                            label: appearance.theme.value,
                            page: "theme",
                            value: "action-theme",
                        },
                        exportRow,
                        syncRow,
                    ],
                },
            ],
            typed
        ),
        ...(found === null
            ? []
            : [
                  {
                      heading: copy.entries,
                      key: "entries",
                      note: ledger.opening === null ? null : more.loadingOlder,
                      rows: found.entries.map(({ details, name, row }) => ({
                          aside: (
                              <span
                                  className={`dash-figure shrink-0 ${row.income ? "text-app-income" : "text-app-spend"}`}
                              >
                                  {amountOf(row)}
                              </span>
                          ),
                          detail: (
                              <>
                                  {details === "" ? (
                                      <CommandMark query={needle} text={ledger.categories.get(row.topId)?.name ?? ""} />
                                  ) : (
                                      <>
                                          {copy.note} <CommandMark query={needle} text={details} />
                                      </>
                                  )}
                                  {accountName(row.accountId) === "" ? null : ` · ${accountName(row.accountId)}`}
                                  {` · ${date.day(row.day)}`}
                              </>
                          ),
                          icon: (
                              <MerchantTile
                                  imageUrl={photoSrc(catalogOf(ledger).transaction(row.id)?.imageKey)}
                                  name={name}
                                  size="md"
                              />
                          ),
                          label: name,
                          page: `entry:${row.id}` as const,
                          ...result(`entry-${row.id}`),
                      })),
                  },
                  {
                      heading: copy.merchants,
                      key: "merchants",
                      rows: found.merchants.map(({ count, name }) => ({
                          aside: countOf(count),
                          icon: tile(Store01Icon),
                          label: name,
                          page: `merchant:${name}` as const,
                          ...result(`merchant-${name}`),
                      })),
                  },
                  {
                      heading: copy.categories,
                      key: "categories",
                      rows: found.categories.map(({ color, count, id, name }) => ({
                          aside: countOf(count),
                          icon: (
                              <span className="flex size-6 shrink-0 items-center justify-center">
                                  <span
                                      className="size-2 rounded-full bg-(--category-tone)"
                                      style={categoryTone(color)}
                                  />
                              </span>
                          ),
                          label: name,
                          page: `category:${id}` as const,
                          ...result(`category-${id}`),
                      })),
                  },
                  {
                      heading: nav.accounts,
                      key: "accounts",
                      rows: found.accounts.map(({ id, name }) => {
                          const books = accounts.find((each) => each.id === id)?.books;
                          return {
                              icon: books ? <AccountTile account={accountLook(books)} size="md" /> : null,
                              label: name,
                              page: `account:${id}` as const,
                              ...result(`account-${id}`),
                          };
                      }),
                  },
              ]),
    ];
    const groups = (pageNeedle === "" ? idle() : results()).filter(
        // A search that finds no entry yet still says that older ones are coming.
        (group) => group.rows.length > 0 || Boolean(group.note)
    );
    const seeAll = () => {
        leave(() => {
            void navigate({ search: (prev) => ({ accounts: prev.accounts, q: query.trim() }), to: "/transactions" });
        });
    };
    return (
        <PaletteList
            empty={
                found === null || groups.length > 0 ? null : (
                    <>
                        <span className="bg-app-fill text-muted-foreground rounded-app-md mb-2 flex size-10 items-center justify-center">
                            <HugeiconsIcon icon={Search01Icon} size={18} strokeWidth={1.5} />
                        </span>
                        <span className="text-app-label text-foreground font-semibold">{copy.noMatches}</span>
                        <span className="text-app-caption text-muted-foreground">
                            {copy.noEntry({ query: query.trim() })}
                        </span>
                        <Button className="mt-3" onClick={() => addEntry(query.trim())} type="button" variant="outline">
                            <HugeiconsIcon icon={Add01Icon} strokeWidth={1.5} />
                            {copy.addAs({ query: query.trim() })}
                        </Button>
                    </>
                )
            }
            end={
                hits.length > 0 && page === null ? (
                    <button
                        className="text-muted-foreground hover:text-app-ink text-app-caption ms-auto cursor-pointer transition-colors pointer-coarse:me-auto"
                        onClick={seeAll}
                        type="button"
                    >
                        {copy.seeAllIn({ count: hits.length })}
                    </button>
                ) : null
            }
            groups={groups}
        />
    );
}
