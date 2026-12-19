/** Shared row highlight contract: the inset ring paints above the row and neighbours drop their divider. */
export const ROW_WRAP = "relative data-[lit=true]:z-10 has-[+[data-lit=true]]:[&_[data-row-head]]:border-b-transparent";

export const ROW_HEAD =
    "relative border-app-rule border-b transition-colors duration-150 hover:bg-app-hover active:bg-app-rule data-[lit=true]:border-b-transparent data-[lit=true]:bg-app-fill data-[lit=true]:hover:bg-app-fill after:pointer-events-none after:absolute after:inset-0 after:z-20 after:rounded-app-sm after:content-[''] data-[lit=true]:after:shadow-[inset_0_0_0_1px_var(--color-app-tint)] has-[[data-row-main]:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--color-app-tint)]";

export const ROW_MAIN = "absolute inset-0 z-0 cursor-pointer appearance-none border-0 bg-transparent p-0 outline-none";
