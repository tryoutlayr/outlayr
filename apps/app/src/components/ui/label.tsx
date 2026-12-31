import { Label as LabelPrimitive } from "@ui-sdk/react/label";
import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";

const LABEL =
    "group/label text-app-body text-app-ink flex min-w-0 items-center gap-2 leading-5 font-medium select-none group-data-[disabled=true]:pointer-events-none peer-disabled:cursor-not-allowed has-disabled:cursor-not-allowed data-disabled:cursor-not-allowed";

function Label({
    className,
    ...props
}: Omit<ComponentProps<typeof LabelPrimitive>, "className"> & { className?: string }) {
    return <LabelPrimitive className={cn(LABEL, className)} {...props} />;
}

export { Label, LABEL };
