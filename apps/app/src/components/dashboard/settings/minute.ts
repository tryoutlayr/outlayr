import { useSyncExternalStore } from "react";

const MINUTE_MS = 60_000;

export const subscribeMinute = (notify: () => void) => {
    const timer = setInterval(notify, MINUTE_MS);
    return () => clearInterval(timer);
};

export const currentMinute = () => Math.floor(Date.now() / MINUTE_MS) * MINUTE_MS;

export const serverMinute = () => 0;

export const useMinute = (seed: number) =>
    useSyncExternalStore(
        subscribeMinute,
        () => Math.max(seed, currentMinute()),
        () => seed
    );
