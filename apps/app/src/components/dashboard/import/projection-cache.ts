import type { BalanceProjection } from "./done-totals";

const remembered = new Map<string, { accountId: string; projection: BalanceProjection }>();

/** Keeps review's rail projection across the switch to the locked saving view, which only receives the draft. */
export function rememberProjection(draftId: string, accountId: string, projection: BalanceProjection) {
    remembered.set(draftId, { accountId, projection });
    if (remembered.size > 8) {
        const oldest = remembered.keys().next().value;
        if (oldest !== undefined) {
            remembered.delete(oldest);
        }
    }
}

export function rememberedProjection(draftId: string, accountId: string) {
    const kept = remembered.get(draftId);
    return kept && kept.accountId === accountId ? kept.projection : null;
}
