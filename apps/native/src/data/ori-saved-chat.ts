import { api } from "@outlayr/backend/convex/_generated/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";

import type { ReadOutcomes } from "@/state/ori-outcomes";

import { sameRows } from "./same-rows";

type Page = NonNullable<FunctionReturnType<typeof api.oriChats.get>>;
type Answer = Error | Page | null | undefined;

interface Held {
    cursors: readonly string[];
    threadId: string | null;
    whole: readonly Page[];
}

/** The first page has no cursor. */
const FIRST = "";
const NO_CURSORS: readonly string[] = [];
const NO_PAGES: readonly Page[] = [];

const readOf = (pages: readonly Page[]): ReadOutcomes | undefined => {
    const end = pages.at(-1);
    return end === undefined ? undefined : { cursor: end.cursor, outcomes: pages.flatMap(({ outcomes }) => outcomes) };
};

/** Page after page from the first one, as far as they were read. */
function pagesOf(answers: Readonly<Record<string, Answer>>): Page[] {
    const pages: Page[] = [];
    let page = answers[FIRST];
    while (page !== undefined && page !== null && !(page instanceof Error)) {
        pages.push(page);
        page = page.cursor === null ? null : answers[page.cursor];
    }
    return pages;
}

/**
 * What the server knows of the changes of a chat, page after page. `chat` is undefined until it answers, and null when
 * the person has no such chat.
 */
export function useOriSavedChat(threadId: string | null) {
    const [held, setHeld] = useState<Held>({ cursors: NO_CURSORS, threadId, whole: NO_PAGES });
    const same = held.threadId === threadId;
    const cursors = same ? held.cursors : NO_CURSORS;
    const whole = same ? held.whole : NO_PAGES;
    const answers: Record<string, Answer> = useQueries(
        threadId === null
            ? {}
            : Object.fromEntries(
                  [FIRST, ...cursors].map((cursor) => [
                      cursor,
                      { args: { cursor: cursor || null, threadId }, query: api.oriChats.get },
                  ])
              )
    );

    const pages = pagesOf(answers);
    const wanted = pages.flatMap(({ cursor }) => cursor ?? []);
    const complete = pages.at(-1)?.cursor === null;
    // A new change moves the end of every page, and until the later ones are read again the last whole reading stands.
    const read = complete && !sameRows(whole, pages) ? pages : whole;
    if (!same || read !== whole || cursors.join(",") !== wanted.join(",")) {
        setHeld({ cursors: wanted, threadId, whole: read });
    }
    return {
        asked: pages[0]?.asked ?? null,
        chat: answers[FIRST] === null ? null : readOf(complete || whole.length === 0 ? pages : whole),
        /** Undefined until the server answers, and null for Personal. */
        profileId: pages[0]?.profileId,
        failed: Object.values(answers).some((answer) => answer instanceof Error),
    };
}
