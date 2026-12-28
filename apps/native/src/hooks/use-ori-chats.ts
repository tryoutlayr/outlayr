import { useMutation, usePaginatedQuery_experimental } from "convex/react";
import { makeFunctionReference } from "convex/server";
import type { PaginationOptions, PaginationResult } from "convex/server";

import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";

const PAGE_SIZE = 30;

// By name until `api.oriChats` is on this branch: swap both for `api.oriChats.list` and `api.oriChats.remove`.
const LIST = makeFunctionReference<"query", { paginationOpts: PaginationOptions }, PaginationResult<OriChat>>(
    "oriChats:list"
);
const REMOVE = makeFunctionReference<"mutation", { threadId: string }, null>("oriChats:remove");

export interface OriChat {
    readonly lastActiveAt: number;
    readonly saved: number;
    readonly threadId: string;
    /** Null until the person types something, as after a first message that was only a photo. */
    readonly title: string | null;
    readonly waiting: number;
}

export interface OriChats {
    /** `undefined` while the first page is on its way. */
    readonly chats: readonly OriChat[] | undefined;
    readonly failed: boolean;
    /** Asks for the next page, if there is one and none is on its way. */
    readonly loadMore: () => void;
    readonly offline: boolean;
    readonly remove: (threadId: string) => Promise<void>;
}

function useConvexOriChats(): OriChats {
    const authenticated = useCloudAuthenticated();
    const offline = useCloudSocketDown();
    const remove = useMutation(REMOVE);
    const { canLoadMore, data, loadMore, status } = usePaginatedQuery_experimental({
        args: authenticated ? {} : "skip",
        initialNumItems: PAGE_SIZE,
        query: LIST,
    });
    return {
        chats: data,
        failed: status === "error",
        loadMore: () => {
            if (canLoadMore) {
                loadMore(PAGE_SIZE);
            }
        },
        offline,
        remove: async (threadId) => {
            await remove({ threadId });
        },
    };
}

const NO_CHATS: OriChats = {
    chats: [],
    failed: false,
    loadMore: () => undefined,
    offline: false,
    remove: () => Promise.resolve(),
};

// Builds without a cloud runtime mount no Convex provider, and its hooks throw without one.
export const useOriChats = cloudRuntime === null ? () => NO_CHATS : useConvexOriChats;
