import { api } from "@outlayr/backend/convex/_generated/api";
import { useMutation, usePaginatedQuery_experimental } from "convex/react";

import { useAuthSession } from "@/lib/auth-session";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";
import { useErasedChats } from "@/state/ori-erasures";

const PAGE_SIZE = 30;

export interface OriChat {
    readonly lastActiveAt: number;
    readonly saved: number;
    readonly startedAt: number;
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
    const isErased = useErasedChats(useAuthSession().billingId);
    const remove = useMutation(api.oriChats.remove);
    const { canLoadMore, data, loadMore, status } = usePaginatedQuery_experimental({
        args: authenticated ? {} : "skip",
        initialNumItems: PAGE_SIZE,
        query: api.oriChats.list,
    });
    return {
        chats: data?.filter((chat) => !isErased(chat)),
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
