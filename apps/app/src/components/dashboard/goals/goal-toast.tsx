import Alert02Icon from "@hugeicons/core-free-icons/Alert02Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMatch } from "@tanstack/react-router";
import { useState } from "react";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { toast } from "@/components/ui/toast";
import { refusedByLimit } from "@/lib/commit-notices";
import type { Ledger } from "@/lib/dashboard-series-ledger";
import { ledgerCommitter } from "@/lib/ledger-committer";
import type { CommitRow } from "@/lib/ledger-committer";
import { ledgerBooks } from "@/lib/ledger-db";
import { reachesOpening } from "@/lib/light-views";
import { cn } from "@/lib/utils";

const TOAST_MS = 6000;

function ToastMark({ tone }: { tone: "success" | "error" }) {
    return (
        <span
            aria-hidden
            className={cn(
                "text-app-bg grid size-[18px] shrink-0 place-items-center rounded-full",
                tone === "error" ? "bg-app-spend" : "bg-app-ink"
            )}
        >
            <HugeiconsIcon icon={tone === "error" ? Alert02Icon : Tick02Icon} size={11} strokeWidth={2.4} />
        </span>
    );
}

/** UI SDK toasts take no icon, so the mark leads the title. */
function markedTitle(tone: "success" | "error", text: string) {
    return (
        <span className="flex items-center gap-3">
            <ToastMark tone={tone} />
            {text}
        </span>
    );
}

function showGoalSuccess(text: string) {
    return toast.success(markedTitle("success", text), { duration: TOAST_MS });
}

function showGoalError(text: string) {
    return toast.error(markedTitle("error", text), { duration: TOAST_MS });
}

export function useGoalCommitter() {
    const db = useLedgerDb();
    const [error, setError] = useState<string | null>(null);
    const userId = useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId });
    const { ledger, strand } = useDashboard();
    const committer = ledgerCommitter(db, userId);
    const current = (): Ledger => ({ ...ledger, books: ledgerBooks(db) });
    const watchOpening = (rows: readonly CommitRow[]) => {
        if (reachesOpening({ books: ledgerBooks(db), opening: ledger.opening }, rows)) {
            strand();
        }
    };
    const start = (rows: readonly CommitRow[], failed: string) => {
        try {
            watchOpening(rows);
            return committer.commit(rows);
        } catch {
            setError(failed);
            return null;
        }
    };
    const commit = (rows: readonly CommitRow[], copy: { failed: string; saved?: string }) => {
        const held = start(rows, copy.failed);
        if (!held) {
            return false;
        }
        const successId = copy.saved === undefined ? undefined : showGoalSuccess(copy.saved);
        void held.settled.then((outcome) => {
            if (outcome.status === "failed" && !refusedByLimit(outcome)) {
                if (successId !== undefined) {
                    toast.dismiss(successId);
                }
                showGoalError(copy.failed);
            }
        });
        return true;
    };
    return { commit, current, error, setError };
}
