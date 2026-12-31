import { HugeiconsIcon } from "@hugeicons/react";
import type { IconSvgElement } from "@hugeicons/react";

import { Button } from "@/components/ui/button";
import type { ButtonProps } from "@/components/ui/button";

type PanelButtonProps = Extract<ButtonProps, { look: "panel" }>;

const SIZES = { lg: "icon-lg", md: "icon", sm: "icon-sm" } as const satisfies Record<string, PanelButtonProps["size"]>;

export interface IconButtonProps extends Omit<PanelButtonProps, "aria-label" | "children" | "look" | "size"> {
    icon: IconSvgElement;
    label: string;
    size?: keyof typeof SIZES;
}

export function IconButton({ icon, label, size = "md", variant = "ghost", ...props }: IconButtonProps) {
    return (
        <Button aria-label={label} look="panel" size={SIZES[size]} variant={variant} {...props}>
            <HugeiconsIcon icon={icon} strokeWidth={2} />
        </Button>
    );
}
