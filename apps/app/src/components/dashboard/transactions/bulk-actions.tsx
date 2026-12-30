import ArrowLeft01Icon from "@hugeicons/core-free-icons/ArrowLeft01Icon";
import CreditCardIcon from "@hugeicons/core-free-icons/CreditCardIcon";
import Delete02Icon from "@hugeicons/core-free-icons/Delete02Icon";
import Download01Icon from "@hugeicons/core-free-icons/Download01Icon";
import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import MagicWand01Icon from "@hugeicons/core-free-icons/MagicWand01Icon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import TickDouble02Icon from "@hugeicons/core-free-icons/TickDouble02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";
import { firstAvailableColor } from "@outlayr/money/category-rules";
import { accountLook } from "@outlayr/money/ledger-log";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { AccountTile } from "@/components/ledger/tiles";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { bulkEdited, toAccount, toCategory } from "@/lib/bulk-writes";
import type { BulkChange } from "@/lib/bulk-writes";
import { categoryPush, newCategory } from "@/lib/category-writes";
import { openAccounts } from "@/lib/dashboard-series-ledger";
import { useEntryOwnership } from "@/lib/entry-ownership";
import { recordBooks, useTagBooks } from "@/lib/ledger-db";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { createdTag, findTag, linkRows, normalizeTagName, TAG_NAME_LIMIT } from "@/lib/rule-writes";

import type { FoldedRow } from "../home/rows";
import { merchantOf, useCategoryOptions } from "./entry-form-parts";
import { tally } from "./model";
import { useRowWrites } from "./row-actions";
import { RuleDialog } from "./rule-dialog-lazy";
import { entryNotices, useDeleteEntries } from "./use-delete";
import type { LedgerList } from "./use-ledger-list";

type Step = "main" | "category" | "account" | "tag";
type Start = Exclude<Step, "account">;

export interface SelectionAction {
    step: Start | "delete";
    anchor: HTMLButtonElement;
}

interface BulkActionsProps {
    action: SelectionAction | null;
    list: LedgerList;
    onClear: () => void;
    onExport: () => void;
    onClose: () => void;
    onDelete: () => void;
    scope: ReactNode;
    picked: readonly FoldedRow[];
}

const nowMs = () => Date.now();

function focusCommand(node: HTMLDivElement | null) {
    node?.focus({ preventScroll: true });
}

function Header({ back, count, title }: { back?: () => void; count: number; title: ReactNode }) {
    const { bulk } = useIntlayer("dashboard-transactions");
    return (
        <div className="border-app-rule flex min-h-10 items-center gap-2 border-b px-2.5">
            {back ? (
                <button
                    aria-label={bulk.back.value}
                    className="text-muted-foreground hover:text-app-ink rounded-app-xs -ms-1 grid size-6 place-items-center"
                    onClick={back}
                    type="button"
                >
                    <HugeiconsIcon icon={ArrowLeft01Icon} size={14} strokeWidth={2} />
                </button>
            ) : null}
            <span className="text-app-label text-app-ink min-w-0 flex-1 truncate font-medium">{title}</span>
            <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums">
                {bulk.selected({ count: String(count) })}
            </span>
            <Kbd>Esc</Kbd>
        </div>
    );
}

const actionItem = (icon: IconSvgElement, label: string, run: () => void, key: string, destructive = false) => (
    <CommandItem className={destructive ? "text-app-spend" : undefined} key={key} onSelect={run} value={key}>
        <HugeiconsIcon className="shrink-0" icon={icon} size={16} strokeWidth={1.8} />
        <span className="min-w-0 flex-1 truncate">{label}</span>
    </CommandItem>
);

const MENUS = ["category", "tag", "main"] as const satisfies readonly Start[];

interface MenuView {
    back: (() => void) | undefined;
    needle: string;
    setNeedle: (needle: string) => void;
    setStep: (step: Step) => void;
    step: Step;
}

/** One popup per button, so switching buttons closes one menu in place while the next opens from its own. */
function ActionMenu({
    action,
    children,
    onClose,
    start,
}: {
    action: SelectionAction | null;
    children: (view: MenuView) => ReactNode;
    onClose: () => void;
    start: Start;
}) {
    const popup = useRef<HTMLDivElement>(null);
    const own = action?.step === start ? action : null;
    // Keep the anchor and contents until the popup has finished closing.
    const [menu, setMenu] = useState(own);
    const [step, setStep] = useState<Step>(start);
    const [needle, setNeedle] = useState("");
    if (own && own !== menu) {
        setMenu(own);
        setStep(start);
        setNeedle("");
    }
    const back = () => {
        setStep(start);
        setNeedle("");
    };
    // The next menu or dialog may already hold focus by the time this popup lets go of it.
    const returnFocus = () => {
        const { activeElement } = document;
        const held = activeElement === document.body || popup.current?.contains(activeElement) === true;
        return held ? (menu?.anchor ?? false) : false;
    };
    return (
        <Popover
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            open={own !== null}
        >
            <PopoverContent
                anchor={menu?.anchor}
                className="bg-app-group! w-80! max-w-[calc(100vw-1rem)] gap-0! overflow-y-auto p-0!"
                collisionPadding={8}
                finalFocus={returnFocus}
                ref={popup}
                side="top"
                sideOffset={12}
            >
                {children({ back: step === start ? undefined : back, needle, setNeedle, setStep, step })}
            </PopoverContent>
        </Popover>
    );
}

export function BulkActions({ action, list, onClear, onExport, onClose, onDelete, scope, picked }: BulkActionsProps) {
    const { ledger } = useDashboard();
    const db = useLedgerDb();
    const committer = useLedgerCommitter(entryNotices);
    const tagBooks = useTagBooks();
    const deleteEntries = useDeleteEntries();
    const writes = useRowWrites();
    const words = useIntlayer("dashboard-ledger");
    const { bulk, form, record } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const expense = useCategoryOptions(ledger, false);
    const income = useCategoryOptions(ledger, true);
    const [ruling, setRuling] = useState(false);

    const entries = picked.flatMap((row) => ("fromId" in row ? [] : [row]));
    const ids = entries.map((row) => row.id);
    const kinds = new Set(entries.map((row) => row.income));
    const { deletesOthers } = useEntryOwnership();
    const deletable = picked.filter((row) => !deletesOthers(row.id));
    const staying = picked.length - deletable.length;
    // With none of them deletable the dialog still opens, and says why.
    const doomed = deletable.length === 0 ? picked : deletable;
    const totals = tally(ledger, doomed);
    const categories = [
        ...(kinds.has(false) ? expense.map((option) => ({ ...option, income: false })) : []),
        ...(kinds.has(true) ? income.map((option) => ({ ...option, income: true })) : []),
    ];

    const detailOf = (target: string) => {
        const names = [...new Set(entries.map((row) => list.names.merchant(row)))].filter((each) => each !== "");
        const lead = names.length === 1 ? names[0] : bulk.entries({ count: String(entries.length) }).value;
        return lead ? `${lead} · ${target}` : target;
    };
    const prepare = (change: BulkChange) => {
        const current = committer.current();
        const edited = bulkEdited(
            current,
            recordBooks(db),
            picked.map((row) => row.id),
            change,
            (values) => form.feeNote({ merchant: merchantOf(current, values) }).value
        );
        return { ...edited, counts: { count: String(edited.count), skipped: String(edited.skipped) } };
    };
    const commitEdit = (change: BulkChange, target: string) => {
        const edit = prepare(change);
        if (edit.count === 0) {
            committer.notify({ failed: true, text: form.saveFailed.value });
            return;
        }
        committer.commitWithUndo(edit.rows, {
            detail: detailOf(target),
            failed: form.saveFailed.value,
            text: edit.skipped === 0 ? bulk.updated(edit.counts).value : bulk.updatedSkipped(edit.counts).value,
        });
        onClose();
        onClear();
    };
    const tagWith = (tagId: string, tagName: string, created: boolean) => {
        const at = nowMs();
        const links = linkRows(
            tagBooks.links,
            ids.map((id) => ({ entry: { id }, tagIds: [tagId] })),
            at
        );
        committer.commitWithUndo([...(created ? [createdTag(tagId, tagName, at)] : []), ...links], {
            detail: detailOf(`#${tagName}`),
            failed: form.saveFailed.value,
            text: words.bulk.tagged({ count: String(ids.length), name: tagName }).value,
        });
        onClose();
        onClear();
    };
    const addCategory = (rawName: string) => {
        const categoryName = normalizeTagName(rawName);
        if (categoryName === "") {
            return;
        }
        const current = committer.current();
        const used = new Set(
            current.books.categories.flatMap((category) =>
                category.deletedAt === null && category.color !== null ? [category.color] : []
            )
        );
        const wantsIncome = kinds.size === 1 && kinds.has(true);
        const made = newCategory(
            current.books.categories,
            {
                color: firstAvailableColor(used),
                emoji: null,
                icon: wantsIncome ? "MoneyBag01" : "Tag01",
                income: wantsIncome,
                name: categoryName,
                parentId: null,
                preset: null,
            },
            crypto.randomUUID(),
            nowMs()
        );
        const edit = prepare(toCategory(made.localId, wantsIncome));
        if (edit.count === 0) {
            committer.notify({ failed: true, text: form.saveFailed.value });
            return;
        }
        committer.commitWithUndo([categoryPush(made), ...edit.rows], {
            detail: detailOf(categoryName),
            failed: form.saveFailed.value,
            text: edit.skipped === 0 ? bulk.updated(edit.counts).value : bulk.updatedSkipped(edit.counts).value,
        });
        onClose();
        onClear();
    };
    const markReviewed = () => {
        const reviewable = entries
            .filter((row) => row.feeFor === null)
            .filter((row) =>
                ledger.books.transactions.some(
                    (doc) => doc.localId === row.id && doc.deletedAt === null && doc.unreviewed
                )
            )
            .map((row) => row.id);
        if (reviewable.length === 0) {
            return;
        }
        if (!writes.reviewed(reviewable)) {
            committer.notify({ failed: true, text: form.saveFailed.value });
        }
        onClose();
        onClear();
    };
    const merchantNames = [
        ...new Set(doomed.flatMap((row) => ("fromId" in row ? [] : [row])).map((row) => list.names.merchant(row))),
    ].filter((each) => each !== "");

    const contents = ({ back, needle, setNeedle, setStep, step }: MenuView) => {
        const name = normalizeTagName(needle).slice(0, TAG_NAME_LIMIT);
        const shownTags = list.tags.filter((tag) => tag.name.toLocaleLowerCase().includes(name.toLocaleLowerCase()));
        const freshTag = name !== "" && findTag(list.tags, name) === undefined;
        const shownCategories = categories.filter(
            (option) =>
                needle.trim() === "" || option.label.toLocaleLowerCase().includes(needle.trim().toLocaleLowerCase())
        );
        return (
            <>
                {step === "main" ? (
                    <>
                        <Header count={picked.length} title={words.selection.actions} />
                        <Command className="outline-none" ref={focusCommand} shouldFilter={false}>
                            <CommandList>
                                {actionItem(
                                    Tag01Icon,
                                    words.bulk.setCategory.value,
                                    () => setStep("category"),
                                    "category"
                                )}
                                {actionItem(
                                    CreditCardIcon,
                                    words.bulk.setAccount.value,
                                    () => setStep("account"),
                                    "account"
                                )}
                                {actionItem(HashtagIcon, words.bulk.addTag.value, () => setStep("tag"), "tag")}
                                {actionItem(
                                    MagicWand01Icon,
                                    bulk.createRule.value,
                                    () => {
                                        onClose();
                                        setRuling(true);
                                    },
                                    "rule"
                                )}
                                {actionItem(
                                    TickDouble02Icon,
                                    words.review.mark.value,
                                    () => {
                                        onClose();
                                        markReviewed();
                                    },
                                    "reviewed"
                                )}
                                {actionItem(
                                    Download01Icon,
                                    words.page.export.value,
                                    () => {
                                        onClose();
                                        onExport();
                                    },
                                    "export"
                                )}
                                {actionItem(Delete02Icon, words.bulk.delete.value, onDelete, "delete", true)}
                            </CommandList>
                        </Command>
                        <div className="px-3 pb-2">{scope}</div>
                    </>
                ) : null}
                {step === "category" ? (
                    <>
                        <Header back={back} count={picked.length} title={words.bulk.setCategory} />
                        <Command shouldFilter={false}>
                            <CommandInput
                                autoFocus
                                onValueChange={setNeedle}
                                placeholder={words.filters.category.value}
                                value={needle}
                            />
                            <CommandList>
                                {shownCategories.map((option) => (
                                    <CommandItem
                                        key={`${option.income}:${option.value}`}
                                        onSelect={() =>
                                            commitEdit(toCategory(option.value, option.income), option.label)
                                        }
                                        value={`${option.income}:${option.value}`}
                                    >
                                        {option.icon}
                                        <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
                                    </CommandItem>
                                ))}
                                {needle.trim() === "" ? null : (
                                    <CommandItem onSelect={() => addCategory(needle)} value="add-category">
                                        <HugeiconsIcon icon={Tag01Icon} size={16} strokeWidth={1.8} />
                                        {record.addCategory}
                                    </CommandItem>
                                )}
                            </CommandList>
                        </Command>
                    </>
                ) : null}
                {step === "account" ? (
                    <>
                        <Header back={back} count={picked.length} title={words.bulk.setAccount} />
                        <Command className="outline-none" ref={focusCommand} shouldFilter={false}>
                            <CommandList>
                                {openAccounts(ledger.books).map((row) => (
                                    <CommandItem
                                        key={row.localId}
                                        onSelect={() => commitEdit(toAccount(row.localId), row.name)}
                                        value={row.localId}
                                    >
                                        <AccountTile account={accountLook(row)} size="sm" />
                                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                                    </CommandItem>
                                ))}
                            </CommandList>
                        </Command>
                    </>
                ) : null}
                {step === "tag" ? (
                    <>
                        <Header back={back} count={picked.length} title={words.bulk.addTag} />
                        <Command shouldFilter={false}>
                            <CommandInput
                                autoFocus
                                maxLength={TAG_NAME_LIMIT}
                                onValueChange={setNeedle}
                                placeholder={words.bulk.searchTags.value}
                                value={needle}
                            />
                            <CommandList>
                                {shownTags.map((tag) => (
                                    <CommandItem
                                        key={tag.localId}
                                        onSelect={() => tagWith(tag.localId, tag.name, false)}
                                        value={tag.localId}
                                    >
                                        <span className="text-muted-foreground font-mono">#</span>
                                        {tag.name}
                                    </CommandItem>
                                ))}
                                {freshTag ? (
                                    <CommandItem
                                        onSelect={() => tagWith(crypto.randomUUID(), name, true)}
                                        value="create-tag"
                                    >
                                        <HugeiconsIcon icon={HashtagIcon} size={16} strokeWidth={1.8} />
                                        {words.bulk.createTag({ name })}
                                    </CommandItem>
                                ) : null}
                            </CommandList>
                        </Command>
                    </>
                ) : null}
            </>
        );
    };

    return (
        <>
            {MENUS.map((start) => (
                <ActionMenu action={action} key={start} onClose={onClose} start={start}>
                    {contents}
                </ActionMenu>
            ))}
            <ConfirmDialog
                action={words.bulk.delete}
                blocked={deletable.length === 0}
                body={
                    <span className="flex flex-col gap-1">
                        <span>
                            {merchantNames.length === 1
                                ? merchantNames[0]
                                : bulk.entries({ count: String(doomed.length) }).value}
                            {" · "}
                            <span className="font-mono tabular-nums">
                                {money(totals.in - totals.out, ledger.currency, "always")}
                            </span>
                        </span>
                        {staying > 0 && deletable.length > 0 ? (
                            <span>
                                {staying === 1
                                    ? words.bulk.othersStayOne
                                    : words.bulk.othersStay({ count: String(staying) })}
                            </span>
                        ) : null}
                        <span className="text-muted-foreground">
                            {deletable.length === 0 ? words.bulk.noneYours : words.bulk.deleteBody}
                        </span>
                    </span>
                }
                cancel={words.bulk.cancel}
                onAction={() => {
                    deleteEntries(deletable.map((row) => row.id));
                    onClear();
                }}
                onOpenChange={(next) => {
                    if (!next) {
                        onClose();
                    }
                }}
                open={action?.step === "delete"}
                title={words.bulk.deleteTitle({ count: String(doomed.length) })}
                tone="destructive"
            />
            <RuleDialog
                onCreated={() => {
                    setRuling(false);
                    onClear();
                }}
                onOpenChange={setRuling}
                open={ruling}
                picked={picked}
            />
        </>
    );
}
