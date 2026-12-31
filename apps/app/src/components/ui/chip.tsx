import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

/** A picked value with a button that takes it back. */
export function Chip({
    children,
    className,
    onRemove,
    removeLabel,
}: {
    children: ReactNode;
    className?: string;
    onRemove: () => void;
    removeLabel: string;
}) {
    return (
        <span
            className={cn(
                "border-border bg-background text-foreground dark:bg-input/30 inline-flex h-6 shrink-0 items-center rounded-full border px-2 text-xs font-medium whitespace-nowrap shadow-xs select-none",
                className
            )}
            data-slot="chip"
        >
            {children}
            <button
                aria-label={removeLabel}
                className="text-muted-foreground hover:bg-foreground/10 hover:text-foreground focus-visible:ring-ring relative ms-1 -me-1 inline-flex size-4 cursor-pointer items-center justify-center rounded-full outline-none after:absolute after:-inset-1.5 focus-visible:ring-2"
                data-slot="chip-remove"
                onClick={onRemove}
                onKeyDown={(event) => {
                    if (event.key === "Backspace" || event.key === "Delete") {
                        event.preventDefault();
                        onRemove();
                    }
                }}
                type="button"
            >
                <svg aria-hidden="true" className="size-3 shrink-0" fill="none" viewBox="0 0 16 16">
                    <path d="M4.5 4.5l7 7m0-7l-7 7" stroke="currentColor" strokeLinecap="round" strokeWidth={1.75} />
                </svg>
            </button>
        </span>
    );
}
