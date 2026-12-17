import { Switch as SwitchPrimitive } from "@base-ui/react/switch";
import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

const SWITCH_CLASS =
    "group/switch bg-app-fill dark:bg-app-edge/80 data-unchecked:ring-app-ghost dark:data-unchecked:ring-app-muted data-unchecked:ring-1 data-unchecked:ring-inset data-checked:bg-app-tint focus-visible:ring-app-tint focus-visible:ring-offset-background relative inline-flex h-(--switch-h) w-(--switch-w) shrink-0 cursor-pointer items-center rounded-full p-0.5 outline-none transition-[background-color,box-shadow] duration-200 focus-visible:ring-2 focus-visible:ring-offset-2 data-disabled:cursor-not-allowed disabled:cursor-not-allowed disabled:opacity-45 data-disabled:opacity-45 [--switch-thumb:var(--color-app-float)]";

const THUMB_CLASS =
    "bg-(--switch-thumb) shadow-[0_1px_2px_rgb(0_0_0/0.18),0_2px_6px_-1px_rgb(0_0_0/0.12)] pointer-events-none relative z-10 block size-[calc(var(--switch-h)-4px)] rounded-full transition-[translate,width] duration-300 ease-out group-data-checked/switch:translate-x-[calc(var(--switch-w)-var(--switch-h))] rtl:group-data-checked/switch:-translate-x-[calc(var(--switch-w)-var(--switch-h))] motion-reduce:transition-none";

// The account menu overrides --switch-h/--switch-w through style to fit its row.
export function Switch({ className, style, ...props }: SwitchPrimitive.Root.Props & { style?: CSSProperties }) {
    const sized: CSSProperties = { "--switch-h": "1.25rem", "--switch-w": "2.125rem", ...style };
    return (
        <SwitchPrimitive.Root data-slot="switch" className={cn(SWITCH_CLASS, className)} style={sized} {...props}>
            <SwitchPrimitive.Thumb data-slot="switch-thumb" className={THUMB_CLASS} />
        </SwitchPrimitive.Root>
    );
}
