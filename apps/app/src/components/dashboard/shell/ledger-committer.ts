import { useMatch } from "@tanstack/react-router";
import { createElement } from "react";
import { useIntlayer } from "react-intlayer";
import { toast } from "sonner";

import { UNDO_HOLD_MS, useAccountFlows, useLedgerDb } from "@/components/dashboard/accounts/flows";
import { noticedCommits } from "@/lib/commit-notices";
import type { NoticeHost } from "@/lib/commit-notices";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { unlessErased } from "@/lib/erasure-mark";
import { ledgerCommitter } from "@/lib/ledger-committer";
import { ledgerBooks } from "@/lib/ledger-db";
import { reachesOpening } from "@/lib/light-views";

import { useDashboard } from "./dashboard";

export interface ToastSurface {
    holdMs: number;
    tone?: "success";
}

const toastHost = ({ holdMs, tone }: ToastSurface, undo: string): NoticeHost => ({
    holdMs,
    show: ({ detail, failed, onUndo, text }) => {
        let id: string | number = "";
        const action = onUndo && {
            label: undo,
            onClick: () => {
                toast.dismiss(id);
                onUndo();
            },
        };
        const options = { action: action || undefined, description: detail, duration: onUndo ? holdMs : undefined };
        const title = createElement("span", null, text);
        if (failed) {
            id = toast.error(title, options);
        } else if (tone === "success") {
            id = toast.success(title, options);
        } else {
            id = toast(title, options);
        }
        return () => toast.dismiss(id);
    },
});

export function useLedgerCommitter(surface?: ToastSurface) {
    const db = useLedgerDb();
    // A pending screen draws the real screen before the loader has answered, so the loader data can be missing.
    const userId = useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId });
    const { ledger, strand } = useDashboard();
    const { toast: showNotice } = useAccountFlows();
    const { flows } = useIntlayer("dashboard-accounts");
    const committer = ledgerCommitter(db, userId);
    const { holdMs, show } = surface
        ? toastHost(surface, flows.undo.value)
        : { holdMs: UNDO_HOLD_MS, show: showNotice };
    const host: NoticeHost = {
        holdMs,
        show: ({ onUndo, ...notice }) => show(onUndo ? { ...notice, onUndo: unlessErased(onUndo) } : notice),
    };
    return {
        ...noticedCommits(
            {
                commit: (rows, policy) => {
                    if (reachesOpening({ books: ledgerBooks(db), opening: ledger.opening }, rows)) {
                        strand();
                    }
                    return committer.commit(rows, policy);
                },
            },
            host
        ),
        current: (): Ledger => ({ ...ledger, books: ledgerBooks(db) }),
        flushAll: committer.flushAll,
        notify: host.show,
        pending: committer.getSnapshot,
        replayable: committer.replayable,
        resume: committer.resume,
        subscribe: committer.subscribe,
    };
}
