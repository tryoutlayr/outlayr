export type InstantSaveStatus = "idle" | "saving" | "saved" | "restored";

interface Entry {
    confirmed: string;
    confirmedSeq: number;
    override: string | null;
    seq: number;
    status: InstantSaveStatus;
    timer?: ReturnType<typeof setTimeout>;
}

export function instantStore() {
    const entries = new Map<string, Entry>();
    const listeners = new Set<() => void>();
    const publish = (key: string, entry: Entry) => {
        entries.set(key, entry);
        for (const listener of listeners) {
            listener();
        }
    };
    const choose = async (
        key: string,
        current: string,
        value: string,
        write: (updatedAt: number) => Promise<boolean>,
        failed: (retry: () => void) => void
    ) => {
        const previous = entries.get(key);
        clearTimeout(previous?.timer);
        // Sync skips equal timestamps, even when two choices arrive within a millisecond.
        const seq = Math.max(Date.now(), (previous?.seq ?? 0) + 1);
        const pending = previous?.status === "saving" || previous?.status === "restored";
        publish(key, {
            confirmed: pending ? previous.confirmed : current,
            confirmedSeq: pending ? previous.confirmedSeq : seq - 1,
            override: value,
            seq,
            status: "saving",
        });

        const saved = await write(seq).catch(() => false);
        const latest = entries.get(key);
        if (!latest || seq <= latest.confirmedSeq) {
            return;
        }
        if (latest.seq !== seq) {
            // An earlier success can change the rollback value, never the choice currently saving.
            if (saved) {
                publish(key, {
                    ...latest,
                    confirmed: value,
                    confirmedSeq: seq,
                    override: latest.status === "restored" ? value : latest.override,
                });
            }
            return;
        }
        const timer = setTimeout(
            () => {
                const entry = entries.get(key);
                if (entry?.seq === seq) {
                    publish(key, { ...entry, override: null, status: "idle" });
                }
            },
            saved ? 2000 : 240
        );
        if (saved) {
            publish(key, { confirmed: value, confirmedSeq: seq, override: null, seq, status: "saved", timer });
            return;
        }
        publish(key, { ...latest, override: latest.confirmed, status: "restored", timer });
        failed(() => {
            const entry = entries.get(key);
            if (entry?.seq === seq) {
                void choose(key, entry.confirmed, value, write, failed);
            }
        });
    };
    return {
        choose,
        get: (key: string) => entries.get(key),
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}
