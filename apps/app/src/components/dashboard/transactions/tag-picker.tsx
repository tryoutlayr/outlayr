import Add01Icon from "@hugeicons/core-free-icons/Add01Icon";
import Search01Icon from "@hugeicons/core-free-icons/Search01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { Chip } from "@/components/ui/chip";
import {
    Combobox,
    ComboboxContent,
    ComboboxEmpty,
    ComboboxItem,
    ComboboxList,
    ComboboxSearch,
    ComboboxTrigger,
} from "@/components/ui/combobox";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { POPUP_MOTION } from "@/components/ui/popup-motion";
import type { CommitRow, LedgerCommit } from "@/lib/ledger-committer";
import type { Tag } from "@/lib/ledger-db";
import { useLedgerBooks, useTagBooks } from "@/lib/ledger-db";
import {
    createdTag,
    entryTags,
    findTag,
    liveTags,
    newLink,
    normalizeTagName,
    TAG_NAME_LIMIT,
    tagUseCounts,
    toggledTag,
} from "@/lib/rule-writes";
import { cn } from "@/lib/utils";

import { entryNotices } from "./use-delete";

const ADD =
    "rounded-app-sm text-muted-foreground hover:bg-app-hover focus-visible:ring-ring/30 inline-flex size-6 shrink-0 items-center justify-center outline-none focus-visible:ring-3";
const COUNT = "text-muted-foreground text-app-label ms-auto ps-3 font-mono tabular-nums";
const ROW = "min-h-app-control text-app-label gap-3 py-2 pr-2 wrap-anywhere whitespace-normal";
// The row that offers the typed name. Tag ids are UUIDs, so it can share their list.
const CREATE = "create";
const typedName = (needle: string) => needle.replace(/^#+/u, "").trim().replaceAll(/\s+/gu, " ");

const holds = new Set<{ commit: LedgerCommit; keys: ReadonlySet<string> }>();

interface TagPickerProps {
    defaultOpen?: boolean;
    editable: boolean;
    entryId: string;
    onDismiss?: () => void;
    onEscape?: () => void;
    showTags?: boolean;
    trigger?: ReactNode;
    triggerClassName?: string;
    triggerLabel?: string;
}

/** An entry's tags, written through one undoable commit per toggle. */
export function TagPicker({
    defaultOpen = false,
    editable,
    entryId,
    onDismiss,
    onEscape,
    showTags = true,
    trigger,
    triggerClassName,
    triggerLabel,
}: TagPickerProps) {
    const committer = useLedgerCommitter(entryNotices);
    const books = useLedgerBooks();
    const tagBooks = useTagBooks();
    const { form } = useIntlayer("dashboard-transactions");
    const { inline } = useIntlayer("dashboard-ledger");
    const wrapper = useRef<HTMLDivElement>(null);
    const selected = entryTags(tagBooks, entryId);
    const save = (rows: readonly CommitRow[]) => {
        if (rows.length === 0) {
            return;
        }
        const keys = new Set(rows.map((row) => `${row.table}:${row.localId}`));
        for (const each of holds) {
            if (rows.some((row) => each.keys.has(`${row.table}:${row.localId}`))) {
                void each.commit.flush();
                holds.delete(each);
            }
        }
        const hold = {
            commit: committer.commitWithUndo(rows, {
                failed: form.saveFailed.value,
                text: inline.tagsSaved.value,
            }),
            keys,
        };
        holds.add(hold);
        void hold.commit.settled.then(() => holds.delete(hold));
    };
    const toggle = (tag: PickedTag) => save(toggledTag(tagBooks, entryId, tag.localId, Date.now()));
    const create = (name: string) => {
        const known = findTag(liveTags(tagBooks), name);
        if (known) {
            save(toggledTag(tagBooks, entryId, known.localId, Date.now()));
            return;
        }
        const at = Date.now();
        const id = crypto.randomUUID();
        save([createdTag(id, name, at), newLink(entryId, id, at)]);
    };
    return (
        <div className="relative z-1 flex max-w-full flex-wrap items-center gap-1.5" ref={wrapper}>
            {showTags
                ? selected.map((tag) =>
                      editable ? (
                          <Chip
                              className="h-auto min-h-6 max-w-full py-0.5 [&>button]:shrink-0"
                              key={tag.localId}
                              onRemove={() => {
                                  const buttons = [...(wrapper.current?.querySelectorAll("button") ?? [])];
                                  const focused = document.activeElement;
                                  const at = focused instanceof HTMLButtonElement ? buttons.indexOf(focused) : -1;
                                  toggle(tag);
                                  if (at !== -1) {
                                      buttons[at + 1]?.focus();
                                  }
                              }}
                              removeLabel={inline.removeTag({ name: tag.name }).value}
                          >
                              <span className="min-w-0 wrap-anywhere whitespace-normal">#{tag.name}</span>
                          </Chip>
                      ) : (
                          <span className="text-muted-foreground max-w-full wrap-anywhere" key={tag.localId}>
                              #{tag.name}
                          </span>
                      )
                  )
                : null}
            {editable ? (
                <TagMenu
                    counts={tagUseCounts(tagBooks, books.transactions)}
                    defaultOpen={defaultOpen}
                    inside={(target) => wrapper.current?.contains(target) ?? false}
                    onCreate={create}
                    onDismiss={onDismiss}
                    onEscape={onEscape}
                    onToggle={toggle}
                    selected={selected}
                    tags={liveTags(tagBooks)}
                    trigger={trigger}
                    triggerClassName={triggerClassName}
                    triggerLabel={triggerLabel}
                />
            ) : null}
        </div>
    );
}

type PickedTag = Pick<Tag, "localId" | "name">;

interface TagMenuProps extends Pick<
    TagPickerProps,
    "defaultOpen" | "onDismiss" | "onEscape" | "trigger" | "triggerClassName" | "triggerLabel"
> {
    counts: ReadonlyMap<string, number>;
    /** A press or focus on these leaves the menu open. */
    inside?: (target: Node) => boolean;
    onCreate: (name: string) => void;
    onToggle: (tag: PickedTag) => void;
    selected: readonly PickedTag[];
    tags: readonly PickedTag[];
}

/** Searches, picks and creates tags. The caller decides what a pick writes, and when. */
export function TagMenu({
    counts,
    defaultOpen = false,
    inside,
    onCreate,
    onDismiss,
    onEscape,
    onToggle,
    selected,
    tags,
    trigger,
    triggerClassName,
    triggerLabel,
}: TagMenuProps) {
    const { bulk, inline } = useIntlayer("dashboard-ledger");
    const [needle, setNeedle] = useState("");
    const selectedIds = selected.map((tag) => tag.localId);
    const typed = typedName(needle);
    const tooLong = typed.length > TAG_NAME_LIMIT;
    const name = normalizeTagName(typed);
    const needleKey = name.toLocaleLowerCase();
    const fresh = name !== "" && !tooLong && !tags.some((tag) => tag.name.toLocaleLowerCase() === needleKey);
    return (
        <Combobox
            autoHighlight="always"
            defaultOpen={defaultOpen}
            filter={(item, query) =>
                item.value === CREATE ||
                item.label.toLocaleLowerCase().includes(normalizeTagName(typedName(query)).toLocaleLowerCase())
            }
            loop={false}
            modal={false}
            multiple
            onOpenChange={(open, details) => {
                if (open) {
                    return;
                }
                if (details.reason === "escape-key") {
                    (onEscape ?? onDismiss)?.();
                    return;
                }
                let target: EventTarget | null = null;
                if (details.reason === "focus-out" && details.event instanceof FocusEvent) {
                    target = details.event.relatedTarget;
                } else if (details.reason === "outside-press") {
                    target = details.event?.target ?? null;
                }
                if (target instanceof Node && inside?.(target)) {
                    details.cancel();
                    return;
                }
                onDismiss?.();
            }}
            onQueryChange={setNeedle}
            onValueChange={(next) => {
                if (next.includes(CREATE)) {
                    onCreate(name);
                    return;
                }
                const tag = tags.find((each) => next.includes(each.localId) !== selectedIds.includes(each.localId));
                if (tag) {
                    onToggle(tag);
                }
            }}
            query={needle}
            value={selectedIds}
        >
            <ComboboxTrigger
                aria-label={triggerLabel ?? bulk.addTag.value}
                bare
                className={cn("app-holds-page", trigger === undefined ? ADD : triggerClassName)}
            >
                {trigger ?? <HugeiconsIcon icon={Add01Icon} size={14} strokeWidth={2} />}
            </ComboboxTrigger>
            <ComboboxContent
                align="start"
                className={cn(POPUP_MOTION, "w-64 min-w-48 overflow-auto p-2")}
                side="bottom"
                sideOffset={4}
            >
                {/* Its own box, so the popup's rules for a field of its own leave this one as it is. */}
                <div>
                    <InputGroup size="sm" variant="panel">
                        <InputGroupAddon>
                            <HugeiconsIcon icon={Search01Icon} size={14} strokeWidth={2} />
                        </InputGroupAddon>
                        <ComboboxSearch
                            aria-label={bulk.searchTags.value}
                            autoFocus
                            onKeyDown={(event) => {
                                // The kit's Backspace in an empty field takes the last tag off the entry, and its
                                // Enter would still toggle a tag that matches the part of the name within the limit.
                                if (
                                    (event.key === "Backspace" && needle === "") ||
                                    (event.key === "Enter" && tooLong)
                                ) {
                                    event.preventDefault();
                                }
                            }}
                            placeholder={bulk.searchTags.value}
                            render={<InputGroupInput />}
                        />
                    </InputGroup>
                    {tooLong ? (
                        <p className="text-destructive text-app-label px-1 pt-1.5">
                            {inline.tagTooLong({ limit: String(TAG_NAME_LIMIT) })}
                        </p>
                    ) : null}
                </div>
                <ComboboxList className="mt-1 max-h-60 [scrollbar-width:auto] has-[[data-slot=combobox-item]:not([hidden])]:p-0">
                    {tags.map((tag) => (
                        <ComboboxItem
                            className={cn(
                                ROW,
                                "pl-9 [&>[data-slot=combobox-item-indicator]]:right-auto [&>[data-slot=combobox-item-indicator]]:left-2"
                            )}
                            key={tag.localId}
                            label={tag.name}
                            value={tag.localId}
                        >
                            <span className="text-muted-foreground font-mono">#</span>
                            <span className="min-w-0 wrap-anywhere whitespace-normal">{tag.name}</span>
                            <span className={COUNT}>{counts.get(tag.localId) ?? 0}</span>
                        </ComboboxItem>
                    ))}
                    {fresh ? (
                        <ComboboxItem className={cn(ROW, "pl-2")} label={name} value={CREATE}>
                            {inline.createNamed({ name })}
                        </ComboboxItem>
                    ) : null}
                </ComboboxList>
                {tooLong ? null : (
                    <ComboboxEmpty className="text-muted-foreground text-app-label justify-start px-1 text-left">
                        {inline.noTagsFound}
                    </ComboboxEmpty>
                )}
            </ComboboxContent>
        </Combobox>
    );
}
