import { useAtomMount } from "@effect/atom-react/Hooks";
import * as Effect from "effect/Effect";
import * as Atom from "effect/reactivity/Atom";
import * as Stream from "effect/Stream";
import type { ReactNode } from "react";
import { useSyncExternalStore } from "react";
import { Alert } from "react-native";

import { localDataAtom, localDataState } from "@/contexts/local-data-context";
import { translateNow } from "@/i18n/runtime";
import { listen, WatchAppState } from "@/lib/app-events";
import { freshEntries } from "@/lib/fresh-entries";
import { appRuntime } from "@/lib/runtime";
import { appAtomRegistry } from "@/state/atom-registry";
import { launchDeferredDeleteCommand } from "@/state/deferred-delete-commands";
import { fireAtomCommand } from "@/state/use-atom-action";

import { commitDeferredDelete, createDeferredDeleteRegistry, deleteFailedTitle } from "./deferred-delete-registry";
import type { DeferredDeleteKind, UndoNotice } from "./deferred-delete-registry";
import type { PendingDeletes } from "./deletion-plan";
import { isOwnedDeletion, takesOthers } from "./entry-ownership";

// At module scope because a held delete outlives its screen; the database is read when its window closes.
const registry = createDeferredDeleteRegistry({
    commit: commitDeferredDelete,
    database: () => localDataState(appAtomRegistry.get(localDataAtom)).db,
    launch: (write) => fireAtomCommand(appAtomRegistry, launchDeferredDeleteCommand, write, {}),
});

// A backgrounded app can be killed, losing an open window's write, so leaving the foreground flushes early.
const flushOnLeaveAtom = appRuntime
    .atom(
        Effect.gen(function* flushOnLeave() {
            const watchAppState = yield* WatchAppState;
            yield* listen(watchAppState, (phase) => phase !== "active").pipe(
                Stream.runForEach(() => registry.flushAll)
            );
        })
    )
    .pipe(Atom.withLabel("deferred-delete:flush-on-leave"));

export function DeferredDeleteProvider({ children }: { children: ReactNode }) {
    useAtomMount(flushOnLeaveAtom);
    return children;
}

export interface DeferredDelete {
    pendingId: string | null;
    /**
     * `notice.body` is a translated toast line for a consequence the title cannot state. False when it would take
     * entries only someone else may delete, which it says itself.
     */
    requestDelete: (id: string, notice?: UndoNotice) => boolean;
}

/** The caller filters on `pendingId`; a second delete of the same kind flushes the first. */
export function useDeferredDelete(kind: DeferredDeleteKind): DeferredDelete {
    const pendingId = useSyncExternalStore(
        (listener: () => void) => registry.subscribe(kind, listener),
        () => registry.pendingId(kind)
    );

    const requestDelete = (id: string, notice?: UndoNotice) => {
        const { db } = localDataState(appAtomRegistry.get(localDataAtom));
        if (db !== null && isOwnedDeletion(kind) && takesOthers(db, kind, id)) {
            Alert.alert(
                translateNow(deleteFailedTitle(kind)),
                translateNow(kind === "row" ? "log.delete.others" : "log.delete.holdsOthers")
            );
            return false;
        }
        if (kind === "row") {
            freshEntries.settle(id);
        }
        registry.requestDelete(kind, id, notice);
        return true;
    };

    return { pendingId, requestDelete };
}

/** For a JS reload, which tears the runtime down without the AppState change that flushes. An effect: yield it. */
export const flushDeferredDeletes = registry.flushAll;

export function usePendingDeletes(): PendingDeletes {
    const account = useDeferredDelete("account").pendingId;
    const category = useDeferredDelete("category").pendingId;
    const purchase = useDeferredDelete("purchase").pendingId;
    const row = useDeferredDelete("row").pendingId;
    return { account, category, purchase, row };
}
