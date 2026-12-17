import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

function Label({ className, ...props }: ComponentProps<"label">) {
    return (
        // oxlint-disable-next-line jsx-a11y/label-has-associated-control -- htmlFor or a wrapped control comes from the caller.
        <label
            data-slot="label"
            className={cn(
                "text-app-label text-app-ink flex items-center gap-2 leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
                className
            )}
            {...props}
        />
    );
}

export { Label };
