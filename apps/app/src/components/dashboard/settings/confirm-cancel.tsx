import ArrowUpRight01Icon from "@hugeicons/core-free-icons/ArrowUpRight01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { api } from "@outlayr/backend/convex/_generated/api";
import { FREE_CAPTURES } from "@outlayr/money/capture-allowance";
import { useEventListener, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useMutation } from "@tanstack/react-query";
import { useRef } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Button } from "@/components/ui/button";
import { FormError } from "@/components/ui/form-error";
import { RecoveryStatus, useRecovery } from "@/components/ui/recovery";
import { convexClient } from "@/lib/convex";
import { FREE_AUTO_LOG, FREE_LIMITS } from "@/lib/free-limits";
import { isRecoveryError } from "@/lib/recovery";

import { SettingsDialogFrame } from "./dialog-footer";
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

/** Opens the Stripe portal, failing in the dialog instead of a toast, and never once the dialog is dismissed. */
function useCancelPortal() {
    // Bumped on every dismissal, so a request still in flight from a dismissed dialog never redirects.
    const attempt = useRef(0);
    // Two clicks in one frame both land before the busy state renders.
    const sending = useRef(false);
    const recovery = useRecovery();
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
        onError: (error, mine) => {
            if (mine === attempt.current) {
                sending.current = false;
                recovery.fail(error);
            }
        },
        onMutate: () => recovery.clear(),
    });
    const { reset } = portal;
    const drop = () => {
        attempt.current += 1;
        sending.current = false;
        recovery.clear();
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
        if (sending.current || recovery.limited) {
            return;
        }
        sending.current = true;
        recovery.clear();
        portal.mutate(attempt.current);
    };
    return {
        drop,
        failed: portal.isError && !isRecoveryError(portal.error),
        leaving: portal.isPending || portal.isSuccess,
        recovery,
        start,
    };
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
    const { confirm, failed, keepPro, opening, use } = useIntlayer("plan");
    const { date } = useFormat();
    const portal = useCancelPortal();
    const cancel = useRef<HTMLButtonElement>(null);
    const { leaving, recovery } = portal;
    const blocked = leaving || recovery.blocked;
    const combined = FREE_AUTO_LOG === FREE_CAPTURES;
    const allowances = combined
        ? [{ free: FREE_AUTO_LOG, label: confirm.autoLog }]
        : [
              { free: FREE_AUTO_LOG, label: use.autoLog },
              { free: FREE_CAPTURES, label: use.captures },
          ];
    const close = () => {
        portal.drop();
        onClose();
    };
    const shown = open && expiresAtMs !== null;
    let notice: ReactNode = null;
    if (recovery.failure) {
        notice = (
            <RecoveryStatus
                className="app-rise-in"
                failure={recovery.failure}
                onRetry={portal.start}
                provider="Stripe"
            />
        );
    } else if (portal.failed) {
        notice = <FormError className="app-rise-in">{failed}</FormError>;
    }
    return (
        <SettingsDialogFrame
            description={confirm.body({
                date: (
                    <span className="text-app-ink font-mono font-medium">
                        {expiresAtMs === null ? "" : date(expiresAtMs)}
                    </span>
                ),
            })}
            finalFocus={finalFocus}
            footer={
                <>
                    {/* Full ink, not the muted default, so the safe answer reads as clearly as the primary one. */}
                    <Button onClick={close} ref={cancel} type="button" variant="ghost">
                        {keepPro}
                    </Button>
                    {/* aria-disabled, not disabled, so focus stays on it for the retry. */}
                    <Button
                        aria-busy={leaving}
                        aria-disabled={blocked}
                        className="aria-disabled:opacity-50"
                        onClick={() => {
                            if (!blocked) {
                                portal.start();
                            }
                        }}
                        type="button"
                        variant="default"
                    >
                        {leaving ? opening : confirm.toStripe}
                        {leaving ? null : <HugeiconsIcon icon={ArrowUpRight01Icon} size={16} strokeWidth={2} />}
                    </Button>
                </>
            }
            initialFocus={cancel}
            onOpenChange={(next) => next || close()}
            open={shown}
            role="alertdialog"
            showCloseButton={false}
            title={confirm.title}
        >
            <table className="text-app-label mt-2 w-full border-collapse">
                <thead className="text-app-caption text-app-muted">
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
            {notice}
        </SettingsDialogFrame>
    );
}
