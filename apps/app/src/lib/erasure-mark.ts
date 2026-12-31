const markKey = (userId: string) => `outlayr-erased:${userId}`;

/** The registry the server rendered from can't say when the last erase was. As none, it would make old news new. */
export const ERASE_UNKNOWN = -1;

const listeners = new Set<() => void>();
let settledHere = 0;
let heardOf = 0;

export const hearErasure = (at: number) => {
    heardOf = Math.max(heardOf, at);
};

/** What this page shows may be erased by now, so nothing on it can be offered back. */
export const isErasing = () => heardOf > settledHere;

/** An Undo offered before an erase would bring back what went. */
export const unlessErased = (undo: () => void) => {
    const offeredAt = heardOf;
    return () => {
        if (heardOf === offeredAt) {
            undo();
        }
    };
};

const jobs = new Set<Promise<void>>();

/** An erase from elsewhere does not start the page over until `job` ends. */
export const keepPageFor = (job: Promise<void>) => {
    jobs.add(job);
    return job.finally(() => jobs.delete(job));
};

export const hasJobs = () => jobs.size > 0;

/** The last erase this browser cleaned up after, by the server's clock. */
export function browserMark(userId: string) {
    try {
        return Number(localStorage.getItem(markKey(userId))) || 0;
    } catch {
        // Storage is off, so nothing was kept.
        return 0;
    }
}

/** The last erase known here, dealt with or not. What is written now was written after it. */
export const lastErasure = (userId: string) => Math.max(heardOf, browserMark(userId));

/** The last erase this page has dealt with. */
export const pageMark = () => settledHere;

export function subscribeMarks(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

const tell = () => {
    for (const listener of listeners) {
        listener();
    }
};

/** This browser cleaned up. The page still shows what went, until it starts over or settles. */
export function markErasure(userId: string, at: number) {
    try {
        localStorage.setItem(markKey(userId), String(Math.max(browserMark(userId), at)));
    } catch {
        // Storage is off: the page still knows.
    }
    tell();
}

/** What this page shows is what the erase left. */
export function settleErasure(at: number) {
    settledHere = Math.max(settledHere, at);
    tell();
}

export const isMark = (key: string) => key.startsWith(markKey(""));

const NOTICE = "outlayr-erased-notice";

export function noteErased() {
    try {
        sessionStorage.setItem(NOTICE, "1");
    } catch {
        // The empty ledger says it by itself.
    }
}

export function takeErased() {
    try {
        const noted = sessionStorage.getItem(NOTICE) !== null;
        sessionStorage.removeItem(NOTICE);
        return noted;
    } catch {
        return false;
    }
}
