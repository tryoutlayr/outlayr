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

/** Whether this page heard of an erase after this call. */
export const watchErasure = () => {
    const from = heardOf;
    return () => heardOf !== from;
};

/** An Undo offered before an erase would bring back what went. */
export const unlessErased = (undo: () => void) => {
    const erasedSince = watchErasure();
    return () => {
        if (!erasedSince()) {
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

/** The last erase this page has dealt with. */
export const pageMark = () => settledHere;

export function subscribeMarks(listener: () => void) {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}

export function markErasure(userId: string, at: number) {
    settledHere = Math.max(settledHere, at);
    try {
        localStorage.setItem(markKey(userId), String(Math.max(browserMark(userId), at)));
    } catch {
        // Storage is off: the page still knows.
    }
    for (const listener of listeners) {
        listener();
    }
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
