import { useSyncExternalStore } from "react";

export type JobState = { status: "done" | "idle" | "running"; error?: undefined } | { error: Error; status: "failed" };

const IDLE: JobState = { status: "idle" };

/**
 * One piece of work the whole app shares, so a second press from another screen, or after the first one closed, joins
 * the run in flight. `start` never rejects: it answers how the run ended.
 */
export function createJob<Args extends readonly unknown[]>(work: (...args: Args) => Promise<void>) {
    let state = IDLE;
    let running: Promise<JobState> | null = null;
    const listeners = new Set<() => void>();
    const move = (next: JobState) => {
        state = next;
        for (const listener of listeners) {
            listener();
        }
        return next;
    };
    const run = async (args: Args) => {
        try {
            await work(...args);
            running = null;
            return move({ status: "done" });
        } catch (cause) {
            running = null;
            return move({ error: cause instanceof Error ? cause : new Error(String(cause)), status: "failed" });
        }
    };
    return {
        /** Forgets how the last run ended. A run in flight stays. */
        clear: () => {
            if (running === null && state !== IDLE) {
                move(IDLE);
            }
        },
        getState: () => state,
        start: (...args: Args) => {
            if (running === null) {
                move({ status: "running" });
                running = run(args);
            }
            return running;
        },
        subscribe: (listener: () => void) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}

export type Job = Pick<ReturnType<typeof createJob>, "getState" | "subscribe">;

export const useJob = ({ getState, subscribe }: Job) => useSyncExternalStore(subscribe, getState, () => IDLE);
