export type RecapHeadlineFact = { kind: "kept"; percent: number } | { kind: "spent" };

/** Kept share leads only when income is tracked, came in, and something stayed; otherwise the spend total leads. */
export function recapHeadlineOf({
    income,
    incomeTracking,
    kept,
}: {
    income: number;
    incomeTracking: boolean;
    kept: number;
}): RecapHeadlineFact {
    if (incomeTracking && income > 0 && kept > 0) {
        return { kind: "kept", percent: kept / income };
    }
    return { kind: "spent" };
}
