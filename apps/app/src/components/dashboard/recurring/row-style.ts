// The ring sits above the cells. Keep both adjacent dividers in layout so selection never moves a row.
export const ROW_WRAP =
    "relative motion-safe:group-data-rows-enter/rows:starting:translate-y-1.5 motion-safe:group-data-rows-enter/rows:starting:opacity-0 motion-safe:transition-[opacity,translate,background-color] motion-safe:duration-(--duration-app-dissolve) motion-safe:[&[inert]]:animate-[app-dissolve-out_var(--duration-app-dissolve)_var(--ease-app-exit)_both] data-[lit=true]:z-10 has-[+[data-lit=true]]:[&_[data-row-head]]:border-b-transparent";
export const ROW_HEAD =
    "relative border-app-rule border-b transition-colors duration-(--duration-app-press) hover:bg-app-hover active:bg-app-rule data-[lit=true]:z-10 data-[lit=true]:rounded-app-sm data-[lit=true]:border-b-transparent data-[lit=true]:bg-app-fill data-[lit=true]:hover:bg-app-fill after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-app-sm after:content-[''] after:transition-shadow after:duration-(--duration-app-press) data-[lit=true]:after:shadow-[inset_0_0_0_1px_var(--color-app-focus)] has-[[data-row-main]:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--color-app-tint)] has-[[data-row-main]:focus-visible]:after:transition-none";

export const ROW_MAIN = "absolute inset-0 z-0 cursor-pointer appearance-none border-0 bg-transparent p-0 outline-none";
