import { useRouteContext } from "@tanstack/react-router";
import { useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerCommitter } from "@/components/dashboard/shell/ledger-committer";
import { toast } from "@/components/ui/toast";
import { profileOf, settingsRows } from "@/lib/ledger-write";

import { instantStore } from "./instant-store";
import type { InstantSaveStatus } from "./instant-store";

export type { InstantSaveStatus } from "./instant-store";

const saves = instantStore();

export function useInstantSetting(
    metaKey: string,
    current: string,
    changes?: (value: string) => Readonly<Record<string, string>>
) {
    const { dbClient } = useRouteContext({ from: "__root__" });
    const committer = useLedgerCommitter();
    const profile = profileOf(dbClient) ?? "personal";
    const key = `${profile}:${metaKey}`;
    const copy = useIntlayer("dashboard-settings").frame;
    const entry = useSyncExternalStore(
        saves.subscribe,
        () => saves.get(key),
        () => undefined
    );
    const value = entry?.override ?? current;
    const status = entry?.status ?? "idle";
    const writeChanges = changes ?? ((next: string) => ({ [metaKey]: next }));
    const notifyFailure = (retry: () => void) => {
        toast.error(copy.saveFailedRestored.value, {
            action: {
                label: copy.retry.value,
                onAction: () => {
                    if ((profileOf(dbClient) ?? "personal") === profile) {
                        retry();
                    }
                },
            },
            duration: 10_000,
        });
    };
    const set = (next: string) => {
        void saves.choose(
            key,
            current,
            next,
            (updatedAt) => committer.commit(settingsRows(writeChanges(next), updatedAt), {}),
            notifyFailure
        );
    };
    return {
        restoring: status === "restored",
        set,
        status,
        value,
    };
}

export const instantStatusText = (status: InstantSaveStatus, saving: string, saved: string) => {
    if (status === "saving") {
        return saving;
    }
    if (status === "saved") {
        return saved;
    }
    return null;
};
