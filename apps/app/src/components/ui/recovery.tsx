import { useMirror, useTimers } from "@outlayr/shared/lifecycle";
import { useState } from "react";
import { useIntlayer } from "react-intlayer";

import { failedAt, failureOf } from "@/lib/error-ref";
import { detailsOf, retryDeadline, retryWait, testCooldownUntil } from "@/lib/recovery";
import { cn } from "@/lib/utils";

export type RecoveryFailure =
    | { deadline: number | null; kind: "rateLimited"; retryAfter?: number }
    | { deadline: null; kind: "unavailable" };

export interface RecoveryControl {
    blocked: boolean;
    clear: () => void;
    fail: (cause: unknown) => boolean;
    failure: RecoveryFailure | null;
    limited: boolean;
    rateLimit: (retryAfter?: number) => void;
    unavailable: () => void;
}

export interface QueryRecovery {
    failure: RecoveryFailure | null;
    limited: boolean;
}

export function useDeadlineActive(deadline: number | null) {
    const timers = useTimers();
    const [expired, setExpired] = useState<number | null>(null);
    useMirror([deadline], () => {
        if (deadline === null) {
            return undefined;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            setExpired(deadline);
            return undefined;
        }
        return timers.after(remaining, () => setExpired(deadline));
    });
    return deadline !== null && expired !== deadline;
}

export function useCooldown(testedAt: number | undefined, cooldownMs: number) {
    const timers = useTimers();
    const deadline = testCooldownUntil(testedAt, cooldownMs);
    const [active, setActive] = useState(false);
    const [retryAfter, setRetryAfter] = useState<number | undefined>(undefined);
    useMirror([deadline], () => {
        if (deadline === null) {
            setActive(false);
            setRetryAfter(undefined);
            return undefined;
        }
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            setActive(false);
            setRetryAfter(undefined);
            return undefined;
        }
        setActive(true);
        setRetryAfter(remaining);
        return timers.after(remaining, () => {
            setActive(false);
            setRetryAfter(undefined);
        });
    });
    return { active, retryAfter };
}

export function recoveryOf(cause: unknown): RecoveryFailure | null {
    const details = detailsOf(cause);
    if (details.kind === "rateLimited") {
        return { deadline: retryDeadline(details.retryAfter), kind: "rateLimited", retryAfter: details.retryAfter };
    }
    if (details.kind === "unavailable") {
        return { deadline: null, kind: "unavailable" };
    }
    return null;
}

export function useRecovery(): RecoveryControl {
    const timers = useTimers();
    const [failure, setFailure] = useState<RecoveryFailure | null>(null);
    const deadline = failure?.kind === "rateLimited" ? failure.deadline : null;
    useMirror([deadline], () => {
        if (deadline === null) {
            return undefined;
        }
        const expire = () => {
            setFailure((current) =>
                current?.kind === "rateLimited" && current.deadline === deadline ? null : current
            );
        };
        const remaining = deadline - Date.now();
        if (remaining <= 0) {
            expire();
            return undefined;
        }
        return timers.after(remaining, expire);
    });
    const rateLimit = (retryAfter?: number) => {
        setFailure({ deadline: retryDeadline(retryAfter), kind: "rateLimited", retryAfter });
    };
    const unavailable = () => {
        setFailure({ deadline: null, kind: "unavailable" });
    };
    const clear = () => {
        setFailure(null);
    };
    const fail = (cause: unknown) => {
        const details = detailsOf(cause);
        if (details.kind === "rateLimited") {
            rateLimit(details.retryAfter);
            return true;
        }
        if (details.kind === "unavailable") {
            unavailable();
            return true;
        }
        return false;
    };
    const limited = failure?.kind === "rateLimited" && failure.deadline !== null;
    const blocked = limited || failure?.kind === "unavailable";
    return { blocked, clear, fail, failure, limited, rateLimit, unavailable };
}

export function useQueryRecovery(error: Error | null | undefined): QueryRecovery {
    const details = error ? failureOf(error, "details") : null;
    const retryAfter = details?.kind === "rateLimited" ? details.retryAfter : undefined;
    const deadline =
        error !== null && error !== undefined && details?.kind === "rateLimited"
            ? retryDeadline(retryAfter, failedAt(error))
            : null;
    const active = useDeadlineActive(deadline);
    if (details === null || details.kind === "offline" || details.kind === "server" || details.kind === "timeout") {
        return { failure: null, limited: false };
    }
    if (details.kind === "unavailable") {
        return { failure: { deadline: null, kind: "unavailable" }, limited: false };
    }
    if (deadline !== null && !active) {
        return { failure: null, limited: false };
    }
    return {
        failure: { deadline, kind: "rateLimited", retryAfter },
        limited: deadline !== null && active,
    };
}

export function RecoveryMessage({ failure, provider }: { failure: RecoveryFailure; provider?: string }) {
    const copy = useIntlayer("recovery");
    if (failure.kind === "unavailable") {
        return copy.unavailable({
            provider: provider === "billing" ? copy.billing.value : (provider ?? copy.service.value),
        });
    }
    const wait = retryWait(failure.retryAfter);
    if (wait.unit === "seconds") {
        return copy.retrySeconds({ count: wait.count });
    }
    if (wait.unit === "minutes") {
        return copy.retryMinutes({ count: wait.count });
    }
    return copy.retryShortly;
}

export function RecoveryStatus({
    className,
    failure,
    onRetry,
    provider,
}: {
    className?: string;
    failure: RecoveryFailure | null;
    onRetry?: () => void;
    provider?: string;
}) {
    const copy = useIntlayer("recovery");
    if (failure === null) {
        return null;
    }
    return (
        <output
            aria-live="polite"
            className={cn(
                "text-app-muted text-app-caption inline-flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1",
                className
            )}
        >
            <span className="min-w-0">
                <RecoveryMessage failure={failure} provider={provider} />
            </span>
            {failure.kind === "unavailable" && onRetry ? (
                <button
                    className="text-app-ink focus-visible:ring-app-tint/25 rounded-app-xs font-medium underline underline-offset-2 outline-none focus-visible:ring-2"
                    onClick={onRetry}
                    type="button"
                >
                    {copy.retry}
                </button>
            ) : null}
        </output>
    );
}
