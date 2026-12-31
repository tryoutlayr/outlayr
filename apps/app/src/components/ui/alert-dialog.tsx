import {
    AlertDialogBackdrop,
    AlertDialogClose,
    AlertDialogContent as AlertDialogContentPart,
    AlertDialogDescription as AlertDialogDescriptionPart,
    AlertDialog as AlertDialogRoot,
    AlertDialogTitle as AlertDialogTitlePart,
} from "@ui-sdk/react/alert-dialog";
import type { AlertDialogProps } from "@ui-sdk/react/alert-dialog";
import type { ComponentProps, ElementType, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { GlassBackdrop } from "@/components/ui/glass";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupContainer } from "@/components/ui/popup-container";
import { popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";

import { Dim } from "./dim";
import { useSurfaceFocus } from "./surface-focus";

/** A kit part that takes our classes, so its class name and children are plain values. */
type Part<Component extends ElementType> = Omit<ComponentProps<Component>, "children" | "className"> & {
    children?: ReactNode;
    className?: string;
};

/** In the body, like every dialog: outside the page's forms and the row that opened it. */
function AlertDialog(props: AlertDialogProps) {
    return <AlertDialogRoot container={popupContainer} {...props} />;
}

function AlertDialogContent({
    className,
    size = "default",
    children,
    finalFocus,
    initialFocus,
    ...props
}: Part<typeof AlertDialogContentPart> & {
    size?: "default" | "sm";
}) {
    const focus = useSurfaceFocus({ finalFocus, initialFocus });
    return (
        <>
            {/* An alert opened from inside a dialog adds no second dim over the one below it. */}
            <AlertDialogBackdrop
                className="bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-nested:hidden data-starting-style:opacity-0 data-takes-over:data-starting-style:opacity-100 motion-reduce:transition-none"
                render={<Dim />}
            />
            <AlertDialogContentPart
                ref={popupMotion}
                data-size={size}
                className={cn(
                    "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-xl text-app-body fixed top-1/2 left-1/2 grid w-112 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 border p-4 shadow-(--shadow-app-popover) outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
                    className
                )}
                {...focus.part}
                render={<div {...focus.surface} />}
                {...props}
            >
                <GlassBackdrop />
                <OverlayHotkeys>{children}</OverlayHotkeys>
            </AlertDialogContentPart>
        </>
    );
}

function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="alert-dialog-header" className={cn("flex flex-col gap-1.5", className)} {...props} />;
}

function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-footer"
            className={cn("flex flex-col-reverse gap-2 sm:flex-row sm:justify-end", className)}
            {...props}
        />
    );
}

function AlertDialogTitle({ className, ...props }: Part<typeof AlertDialogTitlePart>) {
    return (
        <AlertDialogTitlePart
            className={cn("text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em]", className)}
            {...props}
        />
    );
}

function AlertDialogDescription({ className, ...props }: Part<typeof AlertDialogDescriptionPart>) {
    return (
        <AlertDialogDescriptionPart
            className={cn(
                "text-app-body text-app-muted *:[a]:hover:text-app-ink text-balance *:[a]:underline *:[a]:underline-offset-3",
                className
            )}
            {...props}
        />
    );
}

function AlertDialogAction({ className, variant = "default", ...props }: ComponentProps<typeof Button>) {
    return <Button data-slot="alert-dialog-action" variant={variant} className={className} {...props} />;
}

function AlertDialogCancel({
    variant = "outline",
    size = "default",
    ...props
}: Part<typeof AlertDialogClose> & Pick<Extract<ComponentProps<typeof Button>, { look?: "app" }>, "variant" | "size">) {
    return <AlertDialogClose render={<Button variant={variant} size={size} />} {...props} />;
}

export { AlertDialogTrigger } from "@ui-sdk/react/alert-dialog";
export {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
};
