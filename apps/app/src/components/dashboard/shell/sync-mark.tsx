import DatabaseSync01Icon from "@hugeicons/core-free-icons/DatabaseSync01Icon";
import Tick02Icon from "@hugeicons/core-free-icons/Tick02Icon";
import WifiOff01Icon from "@hugeicons/core-free-icons/WifiOff01Icon";
import { HugeiconsIcon } from "@hugeicons/react";
import { useMirror, useTimers } from "@outlayr/shared/lifecycle";
import { Link } from "@tanstack/react-router";
import { useState, useSyncExternalStore } from "react";
import { useIntlayer } from "react-intlayer";

import { useOnline } from "@/hooks/use-online";
import { INITIAL_SYNC, readSync, subscribeSync } from "@/lib/sync-status";
import { cn } from "@/lib/utils";

/** Every save syncs, so a quick one says nothing. */
const SAYS_SYNCING_AFTER = 1000;

const readStatus = () => readSync().status;

function useSlowSync(syncing: boolean) {
    const [slow, setSlow] = useState(false);
    const timers = useTimers();
    useMirror([syncing], () => {
        if (!syncing) {
            return;
        }
        const stop = timers.after(SAYS_SYNCING_AFTER, () => setSlow(true));
        return () => {
            stop();
            setSlow(false);
        };
    });
    return slow;
}

export function SyncMark() {
    const { bar } = useIntlayer("dashboard-shell");
    const online = useOnline();
    const status = useSyncExternalStore(subscribeSync, readStatus, () => INITIAL_SYNC.status);
    const slow = useSlowSync(status === "syncing");
    const mark = (() => {
        if (!online) {
            return { icon: WifiOff01Icon, label: bar.offline, warn: true };
        }
        if (status === "failed") {
            return { icon: DatabaseSync01Icon, label: bar.failed, warn: true };
        }
        return slow
            ? { icon: DatabaseSync01Icon, label: bar.syncing, warn: false }
            : { icon: Tick02Icon, label: bar.synced, warn: false };
    })();
    return (
        <Link
            aria-label={mark.label.value}
            className={cn(
                "hover:bg-app-hover focus-visible:ring-app-tint/40 rounded-app-md text-app-label flex h-9 shrink-0 items-center gap-1.5 px-2 whitespace-nowrap outline-none focus-visible:ring-2",
                mark.warn && "text-app-warn"
            )}
            title={mark.label.value}
            to="/settings/sync"
        >
            <HugeiconsIcon className="shrink-0" icon={mark.icon} size={15} strokeWidth={1.8} />
            <span className="hidden min-[90rem]:inline">{mark.label}</span>
        </Link>
    );
}
