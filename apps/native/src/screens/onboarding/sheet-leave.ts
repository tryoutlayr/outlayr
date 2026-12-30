import { useState } from "react";

// How long the account waits for a sheet that never says it has gone.
export const SHEET_LEAVES_MS = 1000;

/**
 * Signing in remounts the app, and iOS leaves a native sheet that is still up then as a bare full-height panel until
 * its dismissal ends. So the sheet closes first and the account comes in once the platform has taken it away.
 */
export function sheetLeave(close: () => void) {
    let presented = false;
    let waiting: (() => void) | null = null;
    const letIn = () => {
        const activate = waiting;
        waiting = null;
        activate?.();
    };
    return {
        /** For `useProviderSignIn`. */
        onActivate: (activate: () => void) => {
            // Swiped away while the sign-in ran: nothing is left to wait for.
            if (!presented) {
                activate();
                return;
            }
            waiting = activate;
            close();
            setTimeout(letIn, SHEET_LEAVES_MS);
        },
        /** For `useOnMount` inside the sheet's content, which the platform unmounts when the dismissal ends. */
        present: () => {
            presented = true;
            return () => {
                presented = false;
                letIn();
            };
        },
    };
}

export function useSheetLeave() {
    const [leaving, setLeaving] = useState(false);
    const [leave] = useState(() => sheetLeave(() => setLeaving(true)));
    return { ...leave, leaving };
}
