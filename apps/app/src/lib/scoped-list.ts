import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import { scopedStorageKey } from "./profile";

export function scopedList<Row>(base: string, schema: Schema.Decoder<Row>, empty: readonly Row[]) {
    const key = scopedStorageKey(base);
    const decode = Schema.decodeUnknownOption(schema);
    const listeners = new Set<() => void>();
    let current: readonly Row[] | null = null;
    // One bad entry must not cost the rest of the list.
    const readStored = (): readonly Row[] => {
        try {
            const parsed: unknown = JSON.parse(globalThis.localStorage?.getItem(key) ?? "[]");
            return Array.isArray(parsed) ? parsed.flatMap((item) => Option.toArray(decode(item))) : empty;
        } catch {
            return empty;
        }
    };
    const snapshot = () => (current ??= readStored());
    const commit = (next: readonly Row[]) => {
        current = next;
        let stored = false;
        try {
            const storage: Storage | undefined = globalThis.localStorage;
            storage?.setItem(key, JSON.stringify(next));
            stored = storage !== undefined;
        } catch {
            // Blocked or full storage keeps the list for this tab only.
        }
        for (const listener of listeners) {
            listener();
        }
        return stored;
    };
    return {
        commit,
        snapshot,
        subscribe: (listener: () => void) => {
            const onStorage = (event: StorageEvent) => {
                if (event.key === key || event.key === null) {
                    current = null;
                    listener();
                }
            };
            listeners.add(listener);
            globalThis.addEventListener("storage", onStorage);
            return () => {
                listeners.delete(listener);
                globalThis.removeEventListener("storage", onStorage);
            };
        },
    };
}
