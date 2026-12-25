const listeners = new Set<() => void>();

// A refresh wipes rates with an unqualified `DELETE FROM exchangeRates`, which SQLite's truncate optimization exempts
// from the update hook `addDatabaseChangeListener` uses (vendored `sqlite3.h:7090-7095`). The listener set is that
// missing signal.
export function bumpRatesRevision(): void {
    for (const listener of listeners) {
        listener();
    }
}

export function subscribeRatesRevision(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
