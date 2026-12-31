import { api } from "@outlayr/backend/convex/_generated/api";
import { useMutation, usePaginatedQuery_experimental } from "convex/react";

import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { cloudRuntime } from "@/lib/cloud-runtime";
import { useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";
import { useErasedChats } from "@/state/ori-erasures";
import { forgetUnsentIn } from "@/state/ori-unsent";

export const ORI_CHATS_PAGE = 30;

export interface OriChat {
    /** What to call it while `title` is null. */
    readonly about: "installments" | null;
    readonly lastActiveAt: number;
    readonly saved: number;
    readonly startedAt: number;
    readonly threadId: string;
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

/** Those of the profile that is open, or of all of them. */
function useConvexOriChats({ everywhere }: { everywhere: boolean }): OriChats {
    const authenticated = useCloudAuthenticated();
    const offline = useCloudSocketDown();
    const { billingId } = useAuthSession();
    const isErased = useErasedChats(billingId);
    const remove = useMutation(api.oriChats.remove);
    const { canLoadMore, data, loadMore, status } = usePaginatedQuery_experimental({
        args: authenticated ? { ...(!everywhere && { profileId: activeProfileId() ?? null }) } : "skip",
        initialNumItems: ORI_CHATS_PAGE,
        query: api.oriChats.list,
    });
    return {
        chats: data?.filter((chat) => !isErased(chat)),
        failed: status === "error",
        loadMore: () => {
            if (canLoadMore) {
                loadMore(ORI_CHATS_PAGE);
            }
        },
        offline,
        remove: async (threadId) => {
            await remove({ threadId });
            if (billingId !== null) {
                forgetUnsentIn({ threadId, userId: billingId });
            }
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
export const useOriChats = cloudRuntime === null ? (_: { everywhere: boolean }) => NO_CHATS : useConvexOriChats;
