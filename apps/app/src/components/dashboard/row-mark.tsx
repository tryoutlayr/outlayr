/** The fill and ring of the chosen row, drawn once per list. `rowMark` in lib/row-mark.ts carries it. */
export function RowMark() {
    return (
        <span
            aria-hidden
            className="bg-app-fill rounded-app-sm pointer-events-none absolute top-0 left-0 -z-1 opacity-0 shadow-[inset_0_0_0_1px_var(--color-app-focus)]"
            data-row-mark
        />
    );
}
