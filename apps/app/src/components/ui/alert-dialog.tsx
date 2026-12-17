import { AlertDialog as AlertDialogPrimitive } from "@base-ui/react/alert-dialog";
import type { ComponentProps } from "react";

import { Button } from "@/components/ui/button";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { cn } from "@/lib/utils";

function AlertDialog({ ...props }: AlertDialogPrimitive.Root.Props) {
    return <AlertDialogPrimitive.Root data-slot="alert-dialog" {...props} />;
}

function AlertDialogTrigger({ ...props }: AlertDialogPrimitive.Trigger.Props) {
    return <AlertDialogPrimitive.Trigger data-slot="alert-dialog-trigger" {...props} />;
}

function AlertDialogPortal({ ...props }: AlertDialogPrimitive.Portal.Props) {
    return <AlertDialogPrimitive.Portal data-slot="alert-dialog-portal" {...props} />;
}

function AlertDialogOverlay({ className, ...props }: AlertDialogPrimitive.Backdrop.Props) {
    return (
        <AlertDialogPrimitive.Backdrop
            data-slot="alert-dialog-overlay"
            className={cn(
                "fixed inset-0 isolate z-50 bg-[color-mix(in_srgb,var(--color-app-scrim)_20%,transparent)] transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-starting-style:opacity-0 motion-reduce:transition-none",
                className
            )}
            {...props}
        />
    );
}

function AlertDialogContent({
    className,
    size = "default",
    children,
    ...props
}: AlertDialogPrimitive.Popup.Props & {
    size?: "default" | "sm";
}) {
    return (
        <AlertDialogPortal>
            <AlertDialogOverlay />
            <AlertDialogPrimitive.Popup
                data-slot="alert-dialog-content"
                data-size={size}
                className={cn(
                    "app-shell ph-no-capture bg-app-float text-app-ink border-app-strong rounded-app-xl text-app-body fixed top-1/2 left-1/2 z-50 grid w-112 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 gap-4 border p-4 shadow-(--shadow-app-popover) outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
                    className
                )}
                {...props}
            >
                <OverlayHotkeys>{children}</OverlayHotkeys>
            </AlertDialogPrimitive.Popup>
        </AlertDialogPortal>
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

function AlertDialogMedia({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-media"
            className={cn(
                "bg-app-fill text-app-muted rounded-app-sm mb-2 inline-flex size-10 items-center justify-center *:[svg:not([class*='size-'])]:size-6",
                className
            )}
            {...props}
        />
    );
}

function AlertDialogTitle({ className, ...props }: AlertDialogPrimitive.Title.Props) {
    return (
        <AlertDialogPrimitive.Title
            data-slot="alert-dialog-title"
            className={cn("text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em]", className)}
            {...props}
        />
    );
}

function AlertDialogDescription({ className, ...props }: AlertDialogPrimitive.Description.Props) {
    return (
        <AlertDialogPrimitive.Description
            data-slot="alert-dialog-description"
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
    className,
    variant = "outline",
    size = "default",
    ...props
}: AlertDialogPrimitive.Close.Props & Pick<ComponentProps<typeof Button>, "variant" | "size">) {
    return (
        <AlertDialogPrimitive.Close
            data-slot="alert-dialog-cancel"
            className={className}
            render={<Button variant={variant} size={size} />}
            {...props}
        />
    );
}

export {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogMedia,
    AlertDialogOverlay,
    AlertDialogPortal,
    AlertDialogTitle,
    AlertDialogTrigger,
};
