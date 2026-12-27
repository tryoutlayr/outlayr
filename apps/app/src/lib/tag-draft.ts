import type { CommitRow } from "./ledger-committer";
import type { Tag, TagBooks } from "./ledger-db";
import { createdTag, entryTags, findTag, liveTags, toggledTag } from "./rule-writes";

/** A tag picked in a form that has not saved yet. `created` ones exist only there. */
export interface DraftTag extends Pick<Tag, "localId" | "name"> {
    created?: true;
}

/** The rows that leave an entry with exactly these tags, for the commit that writes the entry. */
export function draftTagRows(books: TagBooks, entryId: string, picked: readonly DraftTag[], at: number): CommitRow[] {
    const live = liveTags(books);
    const created: CommitRow[] = [];
    const wanted = new Set<string>();
    for (const tag of picked) {
        // Another device can add the same name, or delete a picked tag, while the form is open.
        const known = live.find((row) => row.localId === tag.localId) ?? findTag(live, tag.name);
        if (known !== undefined) {
            wanted.add(known.localId);
        } else if (tag.created) {
            created.push(createdTag(tag.localId, tag.name, at));
            wanted.add(tag.localId);
        }
    }
    const before = new Set(entryTags(books, entryId).map((tag) => tag.localId));
    const moved = [
        ...[...wanted].filter((tagId) => !before.has(tagId)),
        ...[...before].filter((tagId) => !wanted.has(tagId)),
    ];
    return [...created, ...moved.flatMap((tagId) => toggledTag(books, entryId, tagId, at))];
}
