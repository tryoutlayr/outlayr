import { Label as LabelPrimitive } from "@ui-sdk/react/label";
import { cva } from "class-variance-authority";
import type { VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const labelVariants = cva("", {
    variants: {
        look: {
            app: "text-app-label text-app-ink flex items-center gap-2 leading-none font-medium select-none group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:opacity-50 peer-disabled:cursor-not-allowed peer-disabled:opacity-50",
            // The design canvas's label.
            panel: "group/label text-foreground has-[[aria-invalid=true]]:text-destructive data-invalid:text-destructive flex w-full min-w-0 items-center gap-2 text-sm leading-5 font-medium select-none has-disabled:cursor-not-allowed has-disabled:opacity-50 data-disabled:cursor-not-allowed data-disabled:opacity-50",
        },
    },
    defaultVariants: {
        look: "app",
    },
});

function Label({
    className,
    look,
    ...props
}: Omit<ComponentProps<typeof LabelPrimitive>, "className"> &
    VariantProps<typeof labelVariants> & { className?: string }) {
    return <LabelPrimitive className={cn(labelVariants({ look }), className)} {...props} />;
}

export { Label, labelVariants };
