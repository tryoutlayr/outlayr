import { RegistryContext } from "@effect/atom-react/RegistryContext";
import * as Cause from "effect/Cause";
import { createContext, use, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";

import { useDatabase } from "@/contexts/local-data-context";
import { createAdoptionSlot } from "@/data/adoption-retry";
import type { AdoptionSlot, ReconciledStatus } from "@/data/adoption-retry";
import { useMeta } from "@/data/app-meta";
import { inOptInRegion } from "@/domain/analytics-consent";
import type { AdoptionChoice, AdoptionQuestion } from "@/domain/ledger-adoption";
import { useProLocked, useProPending } from "@/hooks/use-pro-locked";
import { useRegionCode } from "@/hooks/use-region-code";
import { subscribeAppState } from "@/lib/app-state";
import { useAuthSession } from "@/lib/auth-session";
import { currentCloudAccount, subscribeCloudAuthenticated } from "@/lib/convex";
import { activeLedgerIsJoined } from "@/lib/joined-profiles";
import { useMirror } from "@/lib/lifecycle";
import { reconcileLedgerCommand, retryLedgerReconcileCommand } from "@/state/adoption-commands";
import { SILENT } from "@/state/atom-command";
import { completeAdoptionCommand } from "@/state/lifecycle-commands";
import { resumeSyncCommand } from "@/state/sync-commands";
import { fireAtomCommand } from "@/state/use-atom-action";

export type AdoptionStatus = "resolving" | "settled" | "ask" | "working";

export interface LedgerAdoption {
    choose: (choice: AdoptionChoice) => void;
    failed: boolean;
    /** The one on screen, also while its answer is carried out. */
    question: AdoptionQuestion | null;
    status: AdoptionStatus;
    /** The ledger is open, but the server has not confirmed its account yet, so nothing may turn sync on. */
    unconfirmed: boolean;
}

const SETTLED: LedgerAdoption = {
    choose: () => {
        // Nothing left to choose once adoption has settled.
    },
    failed: false,
    question: null,
    status: "settled",
    unconfirmed: false,
};

const LedgerAdoptionContext = createContext<LedgerAdoption>(SETTLED);

export function useLedgerAdoption(): LedgerAdoption {
    return useContext(LedgerAdoptionContext);
}

interface StatusProbe {
    anothers: boolean;
    holding: boolean;
    opensNow: boolean;
    reconciled: AdoptionStatus;
    skipping: boolean;
}

function shownStatus({ anothers, holding, opensNow, reconciled, skipping }: StatusProbe): AdoptionStatus {
    if (anothers) {
        return "resolving";
    }
    if (skipping) {
        return "settled";
    }
    const status = holding ? "resolving" : reconciled;
    return opensNow && status === "resolving" ? "settled" : status;
}

/**
 * Must sit below the splash gate. A failure settles without writing the marker, so the reconciliation stays due for
 * the next launch or a build that can run it.
 */
export function LedgerAdoptionProvider({ children }: { children: ReactNode }) {
    const db = useDatabase();
    const registry = use(RegistryContext);
    const { accountId } = useAuthSession();
    // Read during render rather than awaited, so a reconciled device never shows a frame of the cover.
    const adoptedAccount = useMeta(db, "ledgerAdoption");
    const settled = accountId != null && adoptedAccount === accountId;

    const madeHere = useMeta(db, "profileMadeHere");
    const madeFor = useMeta(db, "syncAccountSubject");
    const waitsForMaker = madeHere && accountId != null && adoptedAccount === null && madeFor !== null;
    // A profile this phone made for the signed-in account opens without a connection, and its check runs behind it.
    const opensNow = waitsForMaker && madeFor === accountId;
    // Made for someone else: it stays covered while the check leaves it, whatever the check reports.
    const anothers = waitsForMaker && madeFor !== accountId;

    const [reconciled, setReconciled] = useState<AdoptionStatus>("resolving");
    const [question, setQuestion] = useState<AdoptionQuestion | null>(null);
    const [failed, setFailed] = useState(false);
    const confirmedFree = useProLocked();
    const entitlementPending = useProPending();
    const regionCode = useRegionCode();
    const freeSyncOptIn = useMeta(db, "freeSyncOptIn");
    // A free account reconciles like a Pro one, except on an EEA/UK device until the person opts in with the sheet
    // or the Settings switch.
    // A joined profile syncs from the moment it is joined, so it never waits for that yes.
    const optInGate = inOptInRegion(regionCode) && freeSyncOptIn !== accountId && !anothers && !activeLedgerIsJoined();
    // Held while the entitlement resolves on a device that asks first: settling hands the local ledger to
    // `RootStack`, and a Pro customer editing it before reconciliation would turn an automatic adoption into a merge.
    const holding = accountId != null && !settled && optInGate && entitlementPending;
    // Skipped for a CONFIRMED free customer on that device; any other answer (including a failed store lookup)
    // reconciles, because settling would claim a check that never ran.
    const skipping = !holding && (accountId == null || settled || (optInGate && confirmedFree));
    const reconcilingFor = holding || skipping ? null : accountId;
    const status = shownStatus({ anothers, holding, opensNow, reconciled, skipping });

    const [startedFor, setStartedFor] = useState<string | null>(null);
    if (reconcilingFor !== startedFor) {
        setStartedFor(reconcilingFor);
        if (reconcilingFor !== null) {
            setReconciled("resolving");
            setFailed(false);
        }
    }
    const show = (outcome: ReconciledStatus) => {
        setQuestion(outcome === "settled" ? null : outcome);
        setReconciled(outcome === "settled" ? "settled" : "ask");
    };
    const retryByAccount = useRef<AdoptionSlot | null>(null);

    useMirror([db, reconcilingFor, registry], () => {
        if (reconcilingFor === null) {
            return;
        }
        let cancelled = false;
        const { current } = retryByAccount;
        const slot = current?.accountId === reconcilingFor ? current : createAdoptionSlot(reconcilingFor);
        retryByAccount.current = slot;
        const input = {
            db,
            report: (outcome: ReconciledStatus) => {
                if (!cancelled) {
                    show(outcome);
                }
            },
            slot,
        };

        fireAtomCommand(registry, reconcileLedgerCommand, input, {});
        const retry = () => fireAtomCommand(registry, retryLedgerReconcileCommand, input, {});
        const stopForeground = subscribeAppState((state) => {
            if (state === "active") {
                retry();
            }
        });
        const stopConnected = subscribeCloudAuthenticated(() => {
            if (currentCloudAccount() === reconcilingFor) {
                retry();
            }
        });

        return () => {
            cancelled = true;
            stopForeground();
            stopConnected();
        };
    });

    // By account and not by the note, which signing out writes while the account is still here. An account that only
    // meets the question has not opened the ledger, so it leaves the pause as it was.
    const openedBy = status === "settled" ? accountId : null;
    useMirror([db, openedBy, registry], () => {
        if (openedBy != null) {
            fireAtomCommand(registry, resumeSyncCommand, { accountId: openedBy, db }, {});
        }
    });

    const choose = (choice: AdoptionChoice) => {
        if (accountId == null || question === null || status !== "ask") {
            return;
        }
        setReconciled("working");
        setFailed(false);
        fireAtomCommand(
            registry,
            completeAdoptionCommand,
            { accountId, choice, db, question },
            {
                onFailure: (cause) => {
                    console.warn("[outlayr] ledger adoption failed", Cause.squash(cause));
                    setFailed(true);
                    setReconciled("ask");
                },
                onSuccess: show,
            },
            SILENT
        );
    };

    const value = { choose, failed, question, status, unconfirmed: accountId != null && !settled && !skipping };

    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider.
    return <LedgerAdoptionContext.Provider value={value}>{children}</LedgerAdoptionContext.Provider>;
}
