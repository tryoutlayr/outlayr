import { useMirror, useOnMount, useTimers } from "@outlayr/shared/lifecycle";
import { useRouteContext } from "@tanstack/react-router";
import { lazy, Suspense, createContext, useContext, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useDashboard } from "@/components/dashboard/shell/dashboard";
import { toast } from "@/components/ui/toast";
import { warmOnIntent } from "@/lib/chunk-reload";
import type { Notice, NoticeHost } from "@/lib/commit-notices";
import type { EntryValues } from "@/lib/entry-writes";
import type { PurchaseSeed } from "@/lib/installment-scan";
import { writeSettings } from "@/lib/ledger-settings";
import type { ScannedEntry } from "@/lib/receipt-scan";
import type { NewTransferValues } from "@/lib/transfer-create";

import type { AccountValues } from "./account-form";
import type { AccountSort } from "./model";
import type { PurchaseEditValues } from "./purchase-edit-form";
import type { PurchaseValues } from "./purchase-form";

export type AccountType = "bank" | "card" | "cash";

export type AccountFlow =
    | { accountId: string; kind: "archive" | "check" | "delete" | "move" }
    | { accountId: string; draft?: AccountValues; kind: "edit" }
    | { draft?: AccountValues; kind: "create"; type: AccountType }
    | { accountId?: string; draft?: PurchaseValues; kind: "purchase"; seed?: PurchaseSeed }
    | { draft?: PurchaseEditValues; kind: "editPurchase"; planId: string }
    | { accountId?: string; kind: "scan" }
    | { accountId?: string; file?: File; kind: "receipt" }
    | { accountId?: string; kind: "transfer"; kinds?: boolean; seed?: NewTransferValues }
    | {
          accountId?: string;
          from?: string;
          income?: boolean;
          kind: "entry";
          note?: string;
          scanned?: ScannedEntry;
          seed?: EntryValues;
      };

interface AccountFlows {
    open: (flow: AccountFlow) => void;
    reopen: (flow: AccountFlow) => void;
    sort: (sort: AccountSort) => void;
    toast: NoticeHost["show"];
}

const FlowsContext = createContext<AccountFlows>({
    open: () => undefined,
    reopen: () => undefined,
    sort: () => undefined,
    toast: () => () => undefined,
});

export const useAccountFlows = () => useContext(FlowsContext);

interface OpenFlow {
    flow: AccountFlow | null;
    open: boolean;
}

type SetFlow = (flow: AccountFlow | null) => void;
type Reopen = (flow: AccountFlow) => void;

const OpenFlowContext = createContext<[OpenFlow, SetFlow, Reopen]>([
    { flow: null, open: false },
    () => undefined,
    () => undefined,
]);

/** Holds the open flow above the ledger's providers, for the mobile bar, which renders outside them. */
export function FlowRoot({ children }: { children: ReactNode }) {
    const [state, setState] = useState<OpenFlow>({ flow: null, open: false });
    const setFlow = (next: AccountFlow | null) =>
        setState((last) => ({ flow: next ?? last.flow, open: next !== null }));
    const reopen = (flow: AccountFlow) => setState((last) => (last.open ? last : { flow, open: true }));
    const value: [OpenFlow, SetFlow, Reopen] = [state, setFlow, reopen];
    // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the tuple for this provider.
    return <OpenFlowContext value={value}>{children}</OpenFlowContext>;
}

export const useOpenFlow = () => useContext(OpenFlowContext)[1];

export function useLedgerDb() {
    return useRouteContext({ from: "/_account/_app", select: (context) => context.dbClient });
}

const loadFlowDialogs = () => import("./flow-dialogs");
const FlowDialogs = lazy(loadFlowDialogs);

const TOAST_MS = 6000;
export const UNDO_HOLD_MS = TOAST_MS * 2;

function ShowToast({ onDone, notice }: { onDone: () => void; notice: Notice }) {
    const { flows } = useIntlayer("dashboard-accounts");
    const undo = flows.undo.value;
    const timers = useTimers();
    useMirror([onDone, notice, undo], () => {
        const action = notice.onUndo
            ? {
                  label: undo,
                  onAction: () => {
                      notice.onUndo?.();
                      onDone();
                  },
              }
            : undefined;
        const options = { action, description: notice.detail, duration: Infinity };
        const id = notice.failed ? toast.error(notice.text, options) : toast.success(notice.text, options);
        const stop = timers.after(TOAST_MS, () => {
            notice.onExpire?.();
            onDone();
        });
        return () => {
            stop();
            toast.dismiss(id);
        };
    });
    return null;
}

/** Holds the dialog that is open and the toast after it. A new toast first settles the one it replaces. */
export function AccountFlowsProvider({ children }: { children: ReactNode }) {
    const [{ flow, open }, setFlow, reopen] = useContext(OpenFlowContext);
    const { ledger } = useDashboard();
    const sortFailed = useIntlayer("dashboard-accounts").flows.reorderFailed.value;
    const [notice, setNotice] = useState<Notice | null>(null);
    const db = useLedgerDb();
    const shown = useRef<Notice | null>(null);
    // A click on Add must not wait on the network for its form.
    useOnMount(() => warmOnIntent(loadFlowDialogs));
    const clearToast = () => {
        shown.current = null;
        setNotice(null);
    };
    const show = (next: Notice) => {
        shown.current?.onExpire?.();
        shown.current = next;
        setNotice(next);
        return () => {
            if (shown.current === next) {
                clearToast();
            }
        };
    };
    // Each flow owns its dialog: every open gets a fresh instance, mounted only until its close motion ends.
    const [mounted, setMounted] = useState<{ flow: AccountFlow; key: number } | null>(null);
    if (open && flow !== null && mounted?.flow !== flow) {
        setMounted({ flow, key: (mounted?.key ?? 0) + 1 });
    }
    const targetGone =
        (flow?.kind === "archive" ||
            flow?.kind === "check" ||
            flow?.kind === "delete" ||
            flow?.kind === "edit" ||
            flow?.kind === "move") &&
        !ledger.books.accounts.some((row) => row.localId === flow.accountId && row.deletedAt === null);
    const flows = {
        open: setFlow,
        reopen,
        sort: (sort: AccountSort) => {
            writeSettings(db, { accountsByHand: String(sort === "order") }).catch(() => {
                show({ failed: true, text: sortFailed });
            });
        },
        toast: show,
    };
    return (
        // oxlint-disable-next-line react/jsx-no-constructed-context-values -- the compiler caches the object for this provider.
        <FlowsContext value={flows}>
            {children}
            {/* Around the dialog, not inside: a first open waits for the form's chunk, never an empty frame. */}
            {mounted ? (
                <Suspense fallback={null}>
                    <FlowDialogs
                        flow={mounted.flow}
                        key={mounted.key}
                        onClose={() => setFlow(null)}
                        onExited={() => setMounted(null)}
                        onSwitch={setFlow}
                        open={open && !targetGone && flow === mounted.flow}
                    />
                </Suspense>
            ) : null}
            {notice ? <ShowToast notice={notice} onDone={clearToast} /> : null}
        </FlowsContext>
    );
}
