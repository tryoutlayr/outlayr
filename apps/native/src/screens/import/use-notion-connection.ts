import { useAtomRefresh, useAtomValue } from "@effect/atom-react/Hooks";
import * as AsyncResult from "effect/reactivity/AsyncResult";

import { useProEntitled } from "@/hooks/use-pro-locked";
import { useAuthSession } from "@/lib/auth-session";
import { notionConnectionAtom } from "@/state/notion-commands";

export function useNotionConnection() {
    const { accountId } = useAuthSession();
    const atom = notionConnectionAtom({ accountId, entitled: useProEntitled() });
    return { connection: useAtomValue(atom), refresh: useAtomRefresh(atom) };
}

/** Null until Notion is connected. */
export function notionWorkspace({ connection }: ReturnType<typeof useNotionConnection>) {
    if (!AsyncResult.isSuccess(connection) || connection.value.kind !== "connected") {
        return null;
    }
    return { name: connection.value.found?.workspaceName ?? null };
}
