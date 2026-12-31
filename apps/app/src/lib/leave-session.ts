let leaving = false;

/** Signing out takes a few requests, and work already on its way must not land on a shared device after it. */
export const leaveSession = () => {
    leaving = true;
};

export const isLeavingSession = () => leaving;
