import * as Schema from "effect/Schema";

import type { PaymentPage } from "./api";
import { updatedAtOf } from "./transform";

export const PAGE_LIMIT = 50;
// The search can list a change a little after its own timestamp.
const OVERLAP_MS = 60 * 60 * 1000;

// Among payments that share an instant, one that changes shifts the rest back, so pages of them overlap.
const TIE_OVERLAP = PAGE_LIMIT / 2;

// Payments are walked oldest change first by date and not by offset: one that changes mid-walk moves to the end,
// which would shift every later offset and skip its neighbor.
export const PaymentCursor = Schema.Struct({
    caughtUp: Schema.Boolean,
    // Null until a first page says where this account's history starts.
    from: Schema.NullOr(Schema.Number),
    // Only for payments that share one instant, which `from` alone cannot get past.
    offset: Schema.Int,
});
export type PaymentCursor = typeof PaymentCursor.Type;

export const FIRST_CURSOR: PaymentCursor = { caughtUp: false, from: null, offset: 0 };

export const resumeFrom = ({ caughtUp, from, offset }: PaymentCursor): PaymentCursor =>
    caughtUp && from !== null
        ? { caughtUp: false, from: from - OVERLAP_MS, offset: 0 }
        : { caughtUp: false, from, offset };

export const cursorAfter = ({ from, offset }: PaymentCursor, { payments, total }: PaymentPage): PaymentCursor => {
    const latest = payments.reduce<number | null>((newest, payment) => {
        const at = payment === null ? null : updatedAtOf(payment);
        return at === null || (newest !== null && newest >= at) ? newest : at;
    }, from);
    const read = offset + payments.length;
    const hasMore = payments.length > 0 && (total === null ? payments.length >= PAGE_LIMIT : read < total);
    if (!hasMore) {
        return { caughtUp: true, from: latest, offset: 0 };
    }
    return { caughtUp: false, from: latest, offset: latest === from ? Math.max(read - TIE_OVERLAP, offset + 1) : 0 };
};
