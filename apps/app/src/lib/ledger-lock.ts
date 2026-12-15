const LEDGER_LOCK = "outlayr-ledger";

// Sign-in takes this before writing so a pending deletion wipe finishes first.
export function withLedgerLock<T>(task: () => Promise<T>): Promise<T> {
    const locks = typeof navigator === "undefined" ? undefined : navigator.locks;
    if (!locks) {
        return task();
    }
    return locks.request(LEDGER_LOCK, { mode: "exclusive" }, () => task());
}
