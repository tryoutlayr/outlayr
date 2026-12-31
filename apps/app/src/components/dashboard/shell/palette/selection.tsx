import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { accountLook } from "@outlayr/money/ledger-log";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { SelectionScope } from "@/components/dashboard/transactions/selection-scope";
import { useSelectionWrites } from "@/components/dashboard/transactions/selection-writes";
import { AccountTile } from "@/components/ledger/tiles";
import { openAccounts } from "@/lib/dashboard-series-ledger";

import { usePaletteClaim } from "../palette-claim";
import type { CheckedRows } from "../palette-claim";
import { matching, PaletteList, rowIcon } from "./list";
import type { PaletteGroup } from "./list";
import { usePalette } from "./pages";

export type SelectionStep = "selection" | "selection-account" | "selection-category" | "selection-tag";

function Steps({ selection, step }: { selection: CheckedRows; step: SelectionStep }) {
    const { close, createRule, query } = usePalette();
    const { ledger } = useDashboard();
    const words = useIntlayer("dashboard-ledger");
    const { bulk, record } = useIntlayer("dashboard-transactions");
    const { nav } = useIntlayer("dashboard");
    const { palette: shell } = useIntlayer("dashboard-shell");
    const writes = useSelectionWrites(selection, close);
    const { onClear, onDelete, onExport, picked, scope, tags } = selection;
    const after = (act: () => void) => () => {
        close();
        act();
    };
    const aside = bulk.selected({ count: String(picked.length) });
    const groupsOf = (): PaletteGroup[] => {
        switch (step) {
            case "selection-category": {
                return [
                    ...matching(
                        [
                            {
                                aside,
                                heading: shell.categories,
                                key: "categories",
                                rows: writes.categories.map((option) => ({
                                    icon: option.icon,
                                    label: option.label,
                                    run: () => writes.setCategory(option),
                                    value: `${option.income}:${option.value}`,
                                    verb: "choose",
                                })),
                            },
                        ],
                        query
                    ),
                    ...(query.trim() === ""
                        ? []
                        : [
                              {
                                  heading: words.bulk.setCategory,
                                  key: "new",
                                  rows: [
                                      {
                                          detail: query.trim(),
                                          icon: rowIcon(Tag01Icon),
                                          label: record.addCategory.value,
                                          run: () => writes.setNewCategory(query),
                                          value: "add-category",
                                      },
                                  ],
                              },
                          ]),
                ];
            }
            case "selection-account": {
                return matching(
                    [
                        {
                            aside,
                            heading: nav.accounts,
                            key: "accounts",
                            rows: openAccounts(ledger.books).map((row) => ({
                                icon: <AccountTile account={accountLook(row)} size="sm" />,
                                label: row.name,
                                run: () => writes.setAccount(row.localId, row.name),
                                value: row.localId,
                                verb: "choose",
                            })),
                        },
                    ],
                    query
                );
            }
            case "selection-tag": {
                const fresh = writes.freshTag(query);
                return [
                    ...matching(
                        [
                            {
                                aside,
                                heading: words.filters.tag,
                                key: "tags",
                                rows: tags.map((tag) => ({
                                    icon: <span className="text-muted-foreground font-mono">#</span>,
                                    label: tag.name,
                                    run: () => writes.setTag(tag),
                                    value: tag.localId,
                                    verb: "choose",
                                })),
                            },
                        ],
                        query
                    ),
                    ...(fresh === null
                        ? []
                        : [
                              {
                                  heading: words.bulk.addTag,
                                  key: "new",
                                  rows: [
                                      {
                                          icon: rowIcon(HashtagIcon),
                                          label: words.bulk.createTag({ name: fresh }).value,
                                          run: () => writes.setNewTag(fresh),
                                          value: "create-tag",
                                      },
                                  ],
                              },
                          ]),
                ];
            }
            default: {
                return matching(
                    [
                        {
                            aside,
                            heading: words.selection.actions,
                            key: "actions",
                            rows: [
                                {
                                    icon: rowIcon(Tag01Icon),
                                    label: words.bulk.setCategory.value,
                                    page: "selection-category",
                                    value: "selection-category",
                                },
                                {
                                    icon: rowIcon(CreditCardIcon),
                                    label: words.bulk.setAccount.value,
                                    page: "selection-account",
                                    value: "selection-account",
                                },
                                {
                                    icon: rowIcon(HashtagIcon),
                                    label: words.bulk.addTag.value,
                                    page: "selection-tag",
                                    value: "selection-tag",
                                },
                                {
                                    icon: rowIcon(MagicWand01Icon),
                                    label: bulk.createRule.value,
                                    run: after(() => createRule(picked, onClear)),
                                    value: "selection-rule",
                                },
                                {
                                    icon: rowIcon(TickDouble02Icon),
                                    label: words.review.mark.value,
                                    run: after(writes.markReviewed),
                                    value: "selection-reviewed",
                                },
                                {
                                    icon: rowIcon(Download01Icon),
                                    label: words.page.export.value,
                                    run: after(onExport),
                                    value: "selection-export",
                                },
                                {
                                    destructive: true,
                                    icon: rowIcon(Delete02Icon),
                                    label: words.bulk.delete.value,
                                    run: after(onDelete),
                                    value: "selection-delete",
                                },
                            ],
                        },
                    ],
                    query
                );
            }
        }
    };
    return (
        <PaletteList
            below={
                step === "selection" ? (
                    <div className="px-4 pb-3">
                        <SelectionScope {...scope} />
                    </div>
                ) : null
            }
            groups={groupsOf()}
        />
    );
}

/** What can be done to the checked rows. They stay checked until something is written. */
export function SelectionPage({ step }: { step: SelectionStep }) {
    const { selection } = usePaletteClaim();
    return selection === null ? <PaletteList groups={[]} /> : <Steps selection={selection} step={step} />;
}
