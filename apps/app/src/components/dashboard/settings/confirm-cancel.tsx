import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import { useEventListener, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useMutation } from "@tanstack/react-query";
import { AlertDialog } from "panelui-web/alert-dialog";
import type { ReactNode } from "react";
import { useRef } from "react";
import { useIntlayer } from "react-intlayer";

import { AlertDialogContent } from "@/components/ui/alert-dialog-content";
import { FormError } from "@/components/ui/form-error";
import { convexClient } from "@/lib/convex";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";

import { Figure, useFormat } from "./plan-parts";

function CompareRow({ free, label, now }: { free: ReactNode; label: ReactNode; now: ReactNode }) {
    return (
        <tr className="border-app-rule border-t align-baseline">
            <th className="text-app-muted py-2.5 pe-2 text-start font-normal wrap-anywhere hyphens-auto" scope="row">
                {label}
            </th>
            <td className="py-2.5 ps-2 text-end whitespace-nowrap">{now}</td>
            <td className="py-2.5 ps-2 text-end whitespace-nowrap">{free}</td>
        </tr>
    );
}

type CancelPortal = ReturnType<typeof useCancelPortal>;

/** Opens the Stripe portal, failing in the dialog instead of a toast, and never once the dialog is dismissed. */
function useCancelPortal() {
    // Bumped on every dismissal, so a request still in flight from a dismissed dialog never redirects.
    const attempt = useRef(0);
    // Two clicks in one frame both land before the busy state renders.
    const sending = useRef(false);
    const portal = useMutation({
        mutationFn: async (mine: number) => {
            const url = await convexClient().action(api.billing.openPortal, {});
            if (mine !== attempt.current) {
                return;
            }
            if (!url) {
                throw new Error("No billing portal URL");
            }
            window.location.assign(url);
        },
        // Offline, a paused request would hold "Opening…" and could redirect long after.
        networkMode: "always",
        onError: (_error, mine) => {
            if (mine === attempt.current) {
                sending.current = false;
            }
        },
    });
    const { reset } = portal;
    const drop = () => {
        attempt.current += 1;
        sending.current = false;
        reset();
    };
    useOnUnmount(() => {
        attempt.current += 1;
    });
    // Back from Stripe out of the back-forward cache, the page still holds the redirect's success.
    useEventListener(
        (listener: (event: PageTransitionEvent) => void) => {
            window.addEventListener("pageshow", listener);
            return () => window.removeEventListener("pageshow", listener);
        },
        (event) => {
            if (event.persisted) {
                drop();
            }
        }
    );
    const start = () => {
        if (sending.current) {
            return;
        }
        sending.current = true;
        portal.mutate(attempt.current);
    };
    return { drop, failed: portal.isError, leaving: portal.isPending || portal.isSuccess, start };
}

function ConfirmCancelBody({ expiresAtMs, portal }: { expiresAtMs: number; portal: CancelPortal }) {
    const { confirm, failed, keepPro, opening, use } = useIntlayer("plan");
    const { date } = useFormat();
    const { leaving } = portal;
    const combined = FREE_AUTO_LOG === FREE_CAPTURES;
    const allowances = combined
        ? [{ free: FREE_AUTO_LOG, label: confirm.autoLog }]
        : [
              { free: FREE_AUTO_LOG, label: use.autoLog },
              { free: FREE_CAPTURES, label: use.captures },
          ];
    return (
        <>
            <AlertDialog.Title>{confirm.title}</AlertDialog.Title>
            <AlertDialog.Description className="text-wrap">
                {confirm.body({
                    date: <span className="text-foreground font-mono font-medium">{date(expiresAtMs)}</span>,
                })}
            </AlertDialog.Description>
            <table className="text-app-label mt-2 w-full border-collapse">
                <thead className="text-app-caption text-muted-foreground">
                    <tr>
                        <td aria-hidden="true" className="pb-2" />
                        <th className="ps-2 pb-2 text-end font-medium" scope="col">
                            {confirm.now}
                        </th>
                        <th className="ps-2 pb-2 text-end font-medium" scope="col">
                            {confirm.onFree}
                        </th>
                    </tr>
                </thead>
                <tbody>
                    <CompareRow free={confirm.off} label={confirm.sync} now={confirm.on} />
                    {allowances.map(({ free, label }) => (
                        <CompareRow
                            free={<Figure>{free}</Figure>}
                            key={label.value}
                            label={label}
                            now={confirm.unlimited}
                        />
                    ))}
                    <CompareRow
                        free={<Figure>{FREE_LIMITS.budgets}</Figure>}
                        label={confirm.budgets}
                        now={confirm.unlimited}
                    />
                </tbody>
            </table>
            {portal.failed ? <FormError className="app-rise-in">{failed}</FormError> : null}
            <AlertDialog.Footer className="max-sm:grid max-sm:gap-2">
                {/* Keep Pro stays the accent answer it was before the redesign. */}
                <AlertDialog.Cancel
                    autoFocus
                    className="bg-primary text-primary-foreground hover:not-disabled:bg-primary/90 hover:not-disabled:text-primary-foreground shadow-xs"
                >
                    {keepPro}
                </AlertDialog.Cancel>
                {/* Not the Action's own promise handling: it draws a spinner and holds the dialog shut.
                    aria-disabled, not disabled, so focus stays on it for the retry. */}
                <AlertDialog.Action
                    aria-busy={leaving}
                    aria-disabled={leaving}
                    className="aria-disabled:opacity-50"
                    onClick={(event) => {
                        event.preventDefault();
                        portal.start();
                    }}
                    variant="soft"
                >
                    {leaving ? opening : confirm.toStripe}
                    {leaving ? null : <HugeiconsIcon icon={ArrowUpRight01Icon} size={16} strokeWidth={2} />}
                </AlertDialog.Action>
            </AlertDialog.Footer>
        </>
    );
}

export function ConfirmCancel({
    expiresAtMs,
    finalFocus,
    onClose,
    open,
}: {
    expiresAtMs: number | null;
    finalFocus: () => HTMLElement | null;
    onClose: () => void;
    open: boolean;
}) {
    const portal = useCancelPortal();
    const close = () => {
        portal.drop();
        onClose();
    };
    return (
        <AlertDialog onOpenChange={(next) => next || close()} open={open && expiresAtMs !== null}>
            <AlertDialogContent className="max-w-[448px]" finalFocus={finalFocus}>
                {expiresAtMs === null ? null : <ConfirmCancelBody expiresAtMs={expiresAtMs} portal={portal} />}
            </AlertDialogContent>
        </AlertDialog>
    );
}
