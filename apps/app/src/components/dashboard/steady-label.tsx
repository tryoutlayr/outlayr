import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A label as wide as its widest option, so choosing one never moves the control or what sits beside it. */
export function SteadyLabel({
    children,
    className,
    options,
}: {
    children: ReactNode;
    className?: string;
    options: readonly string[];
}) {
    return (
        <span className={cn("grid text-start", className)}>
            {options.map((option) => (
                <span aria-hidden className="invisible col-start-1 row-start-1 h-0 overflow-hidden" key={option}>
                    {option}
                </span>
            ))}
            <span className="col-start-1 row-start-1">{children}</span>
        </span>
    );
}
