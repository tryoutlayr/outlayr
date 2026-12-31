/**
 * The row of answers at the end of a dialog or a sheet: natural widths at the end on a desktop, one wide row for the
 * thumb on a phone, until a label needs a row of its own. The padding is the surface's own.
 */
export const ACTIONS =
    "flex shrink-0 flex-wrap items-center justify-end gap-2 max-sm:*:min-h-app-control-lg max-sm:*:min-w-fit max-sm:*:flex-1";

/** What sits apart from the answers, at the start of the row. On a phone it takes the row above them. */
export const ACTIONS_LEAD = "me-auto flex min-w-0 items-center max-sm:basis-full! max-sm:*:flex-1";
