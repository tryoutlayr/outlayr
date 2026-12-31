import DatabaseSync01Icon from "@hugeicons/core-free-icons/DatabaseSync01Icon";
import LockKeyIcon from "@hugeicons/core-free-icons/LockKeyIcon";
import WifiOff01Icon from "@hugeicons/core-free-icons/WifiOff01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useLayoutMirror, useOnUnmount } from "@outlayr/shared/lifecycle";
import { useLocation, useMatch, useNavigate } from "@tanstack/react-router";
import { useConvexAuth } from "convex/react";
import { useRef, useState, useSyncExternalStore } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { useLedgerDb } from "@/components/dashboard/accounts/flows";
import { Button } from "@/components/ui/button";
import { useOnline } from "@/hooks/use-online";
import { ledgerCommitter } from "@/lib/ledger-committer";
import { useDisplayFormat } from "@/lib/ledger-settings";
import { createSpring } from "@/lib/spring";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";
import { cn } from "@/lib/utils";

import { FloatingBar, Steady } from "../floating-bar";
import { StatusBarsNode } from "./status-bars";

const useSync = () => useSyncExternalStore(subscribeSync, readSync, () => INITIAL_SYNC);

const noChanges = () => () => undefined;

/** False through SSR and hydration, so the bars never land somewhere the server did not draw. */
const useHydrated = () =>
    useSyncExternalStore(
        noChanges,
        () => true,
        () => false
    );

const pad = (value: number) => String(value).padStart(2, "0");

/** Rendered inside the bar, not the provider, so it reads the shell's 24-hour preference. */
function ClockTime({ at }: { at: number }) {
    const { clockTime } = useDisplayFormat();
    const date = new Date(at);
    return clockTime(`${pad(date.getHours())}:${pad(date.getMinutes())}`);
}

const SYNC_BAR =
    "ph-no-capture pointer-events-none fixed end-4 bottom-[calc(var(--app-bottom-bar,env(safe-area-inset-bottom))+1rem)] z-40 w-max max-w-[calc(100vw-2rem)] transition-[bottom] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) group-has-[[data-selection-open]]/main:bottom-[calc(var(--app-bottom-bar,env(safe-area-inset-bottom))+5.5rem)] motion-reduce:transition-none lg:group-has-[[data-page-footer]]/main:bottom-28 lg:group-has-[[data-selection-open]]/main:bottom-48 xl:group-has-[[data-page-footer]]/main:bottom-16 xl:group-has-[[data-selection-open]]/main:bottom-32";

const SYNC_OUTPUT = "text-app-label flex max-w-full flex-wrap items-center gap-x-2.5 gap-y-1 px-3 py-2";

const BAR =
    "border-border text-app-label mb-3 flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-y ps-4 pe-2 py-1";

function SyncProgress({ percent }: { percent: number }) {
    const fill = useRef<HTMLSpanElement>(null);
    const motion = useRef<ReturnType<typeof createSpring<"width">> | null>(null);
    useLayoutMirror([percent], () => {
        motion.current ??= createSpring({ width: 0 }, "settle", ({ width }) => {
            if (fill.current) {
                fill.current.style.width = `${width}%`;
            }
        });
        motion.current.to({ width: percent });
        return undefined;
    });
    useOnUnmount(() => motion.current?.stop());
    return (
        <span aria-hidden className="bg-app-fill h-1 w-16 shrink-0 overflow-hidden rounded-full">
            <span className="bg-foreground block h-full w-0" ref={fill} />
        </span>
    );
}

export function SyncCard() {
    const online = useOnline();
    const { peak, status, waiting } = useSync();
    const { sync: copy } = useIntlayer("dashboard-shell");
    const [draining, setDraining] = useState(false);
    if (!online && !draining) {
        setDraining(true);
    } else if (online && status === "upToDate" && draining) {
        setDraining(false);
    }
    const open = online && draining && status === "syncing" && peak > 0;
    const done = peak > 0 ? Math.min(peak, Math.max(0, peak - waiting)) : 0;
    const percent = peak > 0 ? (done / peak) * 100 : 0;
    return (
        <FloatingBar anchor="end" className={SYNC_BAR} open={open}>
            {open ? (
                <output className={SYNC_OUTPUT}>
                    <span className="text-app-muted shrink-0">
                        <HugeiconsIcon icon={DatabaseSync01Icon} size={16} />
                    </span>
                    <span className="font-medium">{copy.syncing}</span>
                    <SyncProgress percent={percent} />
                    <Steady
                        className="text-muted-foreground dash-figure shrink-0 text-end"
                        widest={String(copy.progress({ done: peak, total: peak }))}
                    >
                        {copy.progress({ done, total: peak })}
                    </Steady>
                </output>
            ) : null}
        </FloatingBar>
    );
}

let leaving = false;

export const leaveSession = () => {
    leaving = true;
};

function Bar({
    children,
    className,
    onRise,
    risen,
}: {
    children: ReactNode;
    className?: string;
    onRise: () => void;
    risen: boolean;
}) {
    return (
        <div
            className={cn(BAR, !risen && "app-rise-in", className)}
            onAnimationEnd={(event) => {
                if (event.animationName === "app-rise-in") {
                    onRise();
                }
            }}
        >
            {children}
        </div>
    );
}

/** One bar under the page bar, highest priority first: session, offline, failed sync. */
export function StatusBarsProvider({ children }: { children: ReactNode }) {
    const online = useOnline();
    const { lastSyncedAt, status, waiting } = useSync();
    const { isAuthenticated, isLoading } = useConvexAuth();
    const href = useLocation({ select: (location) => location.href });
    const navigate = useNavigate();
    // The raw committer, not useLedgerCommitter: the route's pending screen has no dashboard or flows context yet.
    const committer = ledgerCommitter(
        useLedgerDb(),
        useMatch({ from: "/_account/_app", select: (match) => match.loaderData?.userId })
    );
    const replayable = useSyncExternalStore(committer.subscribe, committer.replayable, committer.replayable);
    const hydrated = useHydrated();
    const { loadError, offline, session, sync } = useIntlayer("dashboard-shell");
    const [seen, setSeen] = useState(false);
    const [risen, setRisen] = useState(false);
    if (isAuthenticated && !seen) {
        setSeen(true);
    }
    const onRise = () => setRisen(true);
    let bar: ReactNode = null;
    if (seen && !isLoading && !isAuthenticated && !leaving) {
        bar = (
            <Bar onRise={onRise} risen={risen}>
                <HugeiconsIcon className="text-app-warn shrink-0" icon={LockKeyIcon} size={16} />
                <output className="block min-w-0 flex-1 basis-40 wrap-anywhere">
                    {session.bar} <span className="text-muted-foreground">{session.barLine}</span>
                </output>
                {waiting > 0 ? (
                    <span className="text-muted-foreground text-app-caption shrink-0 font-mono">
                        {offline.waiting({ count: waiting })}
                    </span>
                ) : null}
                <Button
                    look="panel"
                    onClick={() => navigate({ search: { redirect: href }, to: "/login" })}
                    size="sm"
                    variant="outline"
                >
                    {session.signIn}
                </Button>
            </Bar>
        );
    } else if (!online) {
        bar = (
            <Bar className="text-app-warn" onRise={onRise} risen={risen}>
                <HugeiconsIcon className="shrink-0" icon={WifiOff01Icon} size={14} strokeWidth={2} />
                <output className="block min-w-0 flex-1 basis-40 wrap-anywhere">{offline.line}</output>
                {waiting > 0 ? <span className="shrink-0 font-mono">{offline.waiting({ count: waiting })}</span> : null}
            </Bar>
        );
    } else if (status === "failed") {
        bar = (
            <Bar onRise={onRise} risen={risen}>
                <HugeiconsIcon className="text-app-warn shrink-0" icon={DatabaseSync01Icon} size={16} />
                <output className="block min-w-0 flex-1 basis-40 wrap-anywhere">
                    {sync.failedLine}
                    {lastSyncedAt === null ? null : (
                        <span className="text-muted-foreground">
                            {" "}
                            {loadError.savedAt({
                                time: (
                                    <span className="text-foreground font-mono font-medium">
                                        <ClockTime at={lastSyncedAt} />
                                    </span>
                                ),
                            })}
                        </span>
                    )}
                </output>
                {replayable > 0 ? (
                    <Button look="panel" onClick={committer.resume} size="sm" variant="ghost">
                        {loadError.retry}
                    </Button>
                ) : (
                    <span className="text-muted-foreground text-app-label shrink-0">{sync.reconnecting}</span>
                )}
            </Bar>
        );
    }
    return <StatusBarsNode value={hydrated ? bar : null}>{children}</StatusBarsNode>;
}
