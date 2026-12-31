import HashtagIcon from "@hugeicons/core-free-icons/HashtagIcon";
import Tag01Icon from "@hugeicons/core-free-icons/Tag01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Kbd } from "@/components/ui/kbd";
import { Popover, PopoverContent } from "@/components/ui/popover";
import { useEntryOwnership } from "@/lib/entry-ownership";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { TAG_NAME_LIMIT } from "@/lib/rule-writes";

import { tally } from "./model";
import { useSelectionWrites } from "./selection-writes";
import type { Selection } from "./selection-writes";
import { useDeleteEntries } from "./use-delete";

/** What opens from the bar itself. The rest of the actions are a page of the palette. */
type Menu = "category" | "tag";

export interface SelectionAction {
    step: Menu | "delete";
    anchor: HTMLButtonElement;
}

interface BulkActionsProps {
    action: SelectionAction | null;
    onClose: () => void;
    selection: Selection;
}

function Header({ count, title }: { count: number; title: ReactNode }) {
    const { bulk } = useIntlayer("dashboard-transactions");
    return (
        <div className="border-app-rule flex min-h-10 items-center gap-2 border-b px-2.5">
            <span className="text-app-label text-app-ink min-w-0 flex-1 truncate font-medium">{title}</span>
            <span className="text-muted-foreground text-app-caption shrink-0 font-mono tabular-nums">
                {bulk.selected({ count: String(count) })}
            </span>
            <Kbd>Esc</Kbd>
        </div>
    );
}

/** One popup per button, so switching buttons closes one menu in place while the next opens from its own. */
function ActionMenu({
    action,
    children,
    onClose,
    menu: own,
}: {
    action: SelectionAction | null;
    children: (needle: string, setNeedle: (needle: string) => void) => ReactNode;
    onClose: () => void;
    menu: Menu;
}) {
    const wanted = action?.step === own ? action : null;
    // Keep the anchor and contents until the popup has finished closing.
    const [menu, setMenu] = useState(wanted);
    const [needle, setNeedle] = useState("");
    if (wanted && wanted !== menu) {
        setMenu(wanted);
        setNeedle("");
    }
    return (
        <Popover
            onOpenChange={(next) => {
                if (!next) {
                    onClose();
                }
            }}
            open={wanted !== null}
        >
            <PopoverContent
                anchor={menu?.anchor}
                className="bg-app-group! w-80! max-w-[calc(100vw-1rem)] gap-0! overflow-y-auto p-0!"
                collisionPadding={8}
                finalFocus={menu?.anchor}
                side="top"
                sideOffset={12}
            >
                {children(needle, setNeedle)}
            </PopoverContent>
        </Popover>
    );
}

const has = (text: string, needle: string) => text.toLocaleLowerCase().includes(needle.trim().toLocaleLowerCase());

export function BulkActions({ action, onClose, selection }: BulkActionsProps) {
    const { ledger } = useDashboard();
    const { merchantOf, onClear, picked, tags } = selection;
    const deleteEntries = useDeleteEntries();
    const writes = useSelectionWrites(selection, onClose);
    const words = useIntlayer("dashboard-ledger");
    const { bulk, record } = useIntlayer("dashboard-transactions");
    const { money } = useDisplayFormat();
    const { deletesOthers } = useEntryOwnership();
    const deletable = picked.filter((row) => !deletesOthers(row.id));
    const staying = picked.length - deletable.length;
    // With none of them deletable the dialog still opens, and says why.
    const doomed = deletable.length === 0 ? picked : deletable;
    const totals = tally(ledger, doomed);
    const merchantNames = [...new Set(doomed.flatMap((row) => ("fromId" in row ? [] : [merchantOf(row)])))].filter(
        (each) => each !== ""
    );

    return (
        <>
            <ActionMenu action={action} menu="category" onClose={onClose}>
                {(needle, setNeedle) => (
                    <>
                        <Header count={picked.length} title={words.bulk.setCategory} />
                        <Command filter={false} onQueryChange={setNeedle} query={needle}>
                            <CommandInput
                                aria-label={words.filters.category.value}
                                autoFocus
                                onEscape={onClose}
                                placeholder={words.filters.category.value}
                            />
                            <CommandList>
                                {writes.categories
                                    .filter((option) => has(option.label, needle))
                                    .map((option) => (
                                        <CommandItem
                                            key={`${option.income}:${option.value}`}
                                            onSelect={() => writes.setCategory(option)}
                                            value={`${option.income}:${option.value}`}
                                        >
                                            {option.icon}
                                            <span className="min-w-0 flex-1 wrap-anywhere">{option.label}</span>
                                        </CommandItem>
                                    ))}
                                {needle.trim() === "" ? null : (
                                    <CommandItem onSelect={() => writes.setNewCategory(needle)} value="add-category">
                                        <HugeiconsIcon icon={Tag01Icon} size={16} strokeWidth={1.8} />
                                        {record.addCategory}
                                    </CommandItem>
                                )}
                            </CommandList>
                        </Command>
                    </>
                )}
            </ActionMenu>
            <ActionMenu action={action} menu="tag" onClose={onClose}>
                {(needle, setNeedle) => {
                    const fresh = writes.freshTag(needle);
                    return (
                        <>
                            <Header count={picked.length} title={words.bulk.addTag} />
                            <Command filter={false} onQueryChange={setNeedle} query={needle}>
                                <CommandInput
                                    aria-label={words.bulk.searchTags.value}
                                    autoFocus
                                    maxLength={TAG_NAME_LIMIT}
                                    onEscape={onClose}
                                    placeholder={words.bulk.searchTags.value}
                                />
                                <CommandList>
                                    {tags
                                        .filter((tag) => has(tag.name, needle))
                                        .map((tag) => (
                                            <CommandItem
                                                key={tag.localId}
                                                onSelect={() => writes.setTag(tag)}
                                                value={tag.localId}
                                            >
                                                <span className="text-muted-foreground font-mono">#</span>
                                                {tag.name}
                                            </CommandItem>
                                        ))}
                                    {fresh === null ? null : (
                                        <CommandItem onSelect={() => writes.setNewTag(fresh)} value="create-tag">
                                            <HugeiconsIcon icon={HashtagIcon} size={16} strokeWidth={1.8} />
                                            {words.bulk.createTag({ name: fresh })}
                                        </CommandItem>
                                    )}
                                </CommandList>
                            </Command>
                        </>
                    );
                }}
            </ActionMenu>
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
                title={
                    doomed.length === 1
                        ? words.bulk.deleteTitleOne
                        : words.bulk.deleteTitle({ count: String(doomed.length) })
                }
                tone="destructive"
            />
        </>
    );
}
