import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

/** The app's single-line field on the input surface. */
export function Input({ className, type = "text", ...props }: ComponentProps<"input">) {
    return (
        <input
            className={cn(
                "border-app-rule bg-app-input text-app-body text-app-ink placeholder:text-muted-foreground focus-visible:border-app-tint focus-visible:ring-app-tint/22 aria-invalid:border-app-warn h-app-control rounded-app-sm w-full min-w-0 border px-3 shadow-(--shadow-app-panel) outline-none focus-visible:ring-3 disabled:pointer-events-none disabled:opacity-50",
                className
            )}
            data-slot="input"
            type={type}
            {...props}
        />
    );
}
