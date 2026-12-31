import { Switch as SwitchPrimitive, SwitchThumb } from "@ui-sdk/react/switch";
import type { ComponentProps, CSSProperties } from "react";

import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

const SIZE = {
    xs: ["1rem", "1.75rem"],
    sm: ["1.25rem", "2.125rem"],
    md: ["1.5rem", "2.625rem"],
    lg: ["1.75rem", "3.125rem"],
    xl: ["2rem", "3.625rem"],
} as const;

export type SwitchProps = Omit<Styled<ComponentProps<typeof SwitchPrimitive>>, "style"> & {
    label?: string;
    pending?: boolean;
    size?: keyof typeof SIZE;
    style?: CSSProperties;
};

const ROOT =
    "group/switch relative inline-flex h-(--switch-h) w-(--switch-w) shrink-0 cursor-pointer items-center rounded-full border-0 bg-app-fill p-0.5 ring-1 ring-app-ghost ring-inset outline-none transition-colors duration-(--duration-app-press) ease-(--ease-app-dissolve) data-checked:bg-app-tint focus-visible:ring-3 focus-visible:ring-app-tint/25 data-disabled:cursor-not-allowed data-disabled:opacity-45 disabled:opacity-45 dark:ring-app-muted";

const THUMB =
    "relative block size-[calc(var(--switch-h)-4px)] rounded-full bg-app-float shadow-(--shadow-app-segment) transition-transform duration-(--duration-app-press) ease-(--ease-app-dissolve) data-checked:translate-x-[calc(var(--switch-w)-var(--switch-h))] rtl:data-checked:-translate-x-[calc(var(--switch-w)-var(--switch-h))]";

export function Switch({ className, label, pending = false, size = "sm", style, ...props }: SwitchProps) {
    const [height, width] = SIZE[size];
    const variables: CSSProperties = { "--switch-h": height, "--switch-w": width, ...style };
    return (
        <SwitchPrimitive
            aria-busy={pending || undefined}
            aria-label={label}
            className={cn(ROOT, className)}
            {...props}
            readOnly={pending || props.readOnly}
            style={variables}
        >
            <SwitchThumb className={THUMB} />
        </SwitchPrimitive>
    );
}
