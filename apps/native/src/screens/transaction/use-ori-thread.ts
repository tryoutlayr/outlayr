import { api } from "@outlayr/backend/convex/_generated/api";
import { useQueries } from "convex/react";
import type { FunctionReturnType } from "convex/server";
import { useState } from "react";

import { newId } from "@/domain/ids";
import { activeProfileId } from "@/lib/active-profile";
import { useAuthSession } from "@/lib/auth-session";
import { useCloudAuthenticated, useCloudSocketDown } from "@/lib/convex";
import { useMirror, useOnUnmount, useTimers, useWhen } from "@/lib/lifecycle";
import { openOriChat, useOpenOriChat } from "@/screens/ori-chats/open-chat";
import { useErasedChats } from "@/state/ori-erasures";
import { leftChat, NO_CHAT } from "@/state/ori-unsent";

type Latest = FunctionReturnType<typeof api.oriChats.latest>;

/** A chat belongs to the profile it was started in. Switching to another one starts the app again. */
const latestHere = () => ({ latest: { args: { profileId: activeProfileId() ?? null }, query: api.oriChats.latest } });

/** A cold start has no connection for a moment, which is not being offline. */
const CONNECT_GRACE_MS = 5000;

/** Whether something that needs the connection has waited too long for it. */
export function useWaitedOffline(waiting: boolean) {
    const timers = useTimers();
    const down = useCloudSocketDown();
    const [offline, setOffline] = useState(false);
    useWhen(waiting && down, () => {
        const stop = timers.after(CONNECT_GRACE_MS, () => setOffline(true));
        return () => {
            stop();
            setOffline(false);
        };
    });
    return offline;
}

/** Which chat the screen is on: the last one, the one picked in the list, or a new one that gets its id here. */
export function useOriThread() {
    const { billingId } = useAuthSession();
    const signedIn = useCloudAuthenticated();
    const open = useOpenOriChat();
    const [made, setMade] = useState(() => ({ sent: false, threadId: newId() }));
    if (open.kind === "new" && made.sent) {
        setMade({ sent: false, threadId: newId() });
    }
    /** The chat that opened by itself, which gives way to the next one when it is deleted. */
    const [automatic, setAutomatic] = useState<string | null>(null);

    const looking = open.kind === "latest";
    const answer: Latest | Error | undefined = useQueries(looking && signedIn ? latestHere() : {}).latest;
    const isErased = useErasedChats(billingId);
    const latest = answer && !(answer instanceof Error) && isErased(answer) ? null : answer;
    useMirror([looking, latest, billingId], () => {
        // A late answer never takes the place of what the person picked.
        if (openOriChat.get().kind !== "latest") {
            return undefined;
        }
        const left = billingId === null ? undefined : leftChat(billingId);
        if (left !== undefined && left.threadId !== NO_CHAT) {
            setAutomatic(left.threadId);
            openOriChat.show(left.threadId);
        } else if (billingId === null || left !== undefined || latest === null) {
            openOriChat.startNew();
        } else if (latest !== undefined && !(latest instanceof Error)) {
            setAutomatic(latest.threadId);
            openOriChat.show(latest.threadId);
        }
        return undefined;
    });

    const offline = useWaitedOffline(looking);
    useOnUnmount(openOriChat.reset);

    const threadId = open.kind === "chat" ? open.threadId : made.threadId;
    return {
        automatic: automatic === threadId,
        failed: latest instanceof Error,
        isNew: threadId === made.threadId && !made.sent,
        /** Loading the last chat, so `threadId` is not the one to show. */
        looking,
        /** Made on this phone, so the server not knowing it does not mean it was deleted. */
        mine: threadId === made.threadId,
        /** The first message of a new chat is on its way. */
        named: () => {
            if (threadId === made.threadId && !made.sent) {
                setMade({ sent: true, threadId });
                openOriChat.show(threadId);
            }
        },
        offline,
        threadId,
        userId: billingId,
    };
}
