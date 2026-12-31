import {
    AlertDialogBackdrop,
    AlertDialogClose,
    AlertDialogContent as AlertDialogContentPart,
    AlertDialogDescription as AlertDialogDescriptionPart,
    AlertDialog as AlertDialogRoot,
    AlertDialogTitle as AlertDialogTitlePart,
} from "@ui-sdk/react/alert-dialog";
import type { AlertDialogProps } from "@ui-sdk/react/alert-dialog";
import type { ComponentProps } from "react";

import { ACTIONS } from "@/components/ui/actions";
import { Button } from "@/components/ui/button";
import { OverlayHotkeys } from "@/components/ui/overlay-hotkeys";
import { popupContainer } from "@/components/ui/popup-container";
import { popupMotion } from "@/components/ui/popup-motion";
import { cn } from "@/lib/utils";
import type { Styled } from "@/lib/utils";

import { Dim } from "./dim";
import { useSurfaceFocus } from "./surface-focus";
import type { SurfaceProps } from "./surface-focus";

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
}: SurfaceProps<ComponentProps<typeof AlertDialogContentPart>> & {
    size?: "default" | "sm";
}) {
    const focus = useSurfaceFocus({ finalFocus, initialFocus });
    return (
        <>
            {/* An alert opened from inside a dialog adds no second dim over the one below it. */}
            <AlertDialogBackdrop
                className="app-glass-dim transition-opacity duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:opacity-0 data-nested:hidden data-starting-style:opacity-0 data-takes-over:data-starting-style:opacity-100 motion-reduce:transition-none"
                render={<Dim />}
            />
            <AlertDialogContentPart
                ref={popupMotion}
                data-size={size}
                className={cn(
                    "app-shell app-glass app-glass-panel ph-no-capture text-app-ink text-app-body fixed top-1/2 left-1/2 flex w-112 max-w-[calc(100%-2rem)] -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden outline-hidden transition-[opacity,scale] duration-(--duration-app-dissolve) ease-(--ease-app-dissolve) data-ending-style:scale-95 data-ending-style:opacity-0 data-starting-style:scale-95 data-starting-style:opacity-0 motion-reduce:transition-none",
                    className
                )}
                {...focus.part}
                render={<div {...focus.surface} />}
                {...props}
            >
                <OverlayHotkeys>{children}</OverlayHotkeys>
            </AlertDialogContentPart>
        </>
    );
}

function AlertDialogHeader({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-header"
            className={cn("flex flex-col gap-1.5 px-5 pt-5 pb-4", className)}
            {...props}
        />
    );
}

/** Figures under the question, on the header's own margins. */
function AlertDialogBody({ className, ...props }: ComponentProps<"div">) {
    return <div data-slot="alert-dialog-body" className={cn("px-5 pb-4", className)} {...props} />;
}

function AlertDialogFooter({ className, ...props }: ComponentProps<"div">) {
    return (
        <div
            data-slot="alert-dialog-footer"
            className={cn(ACTIONS, "border-app-rule border-t px-5 py-3.5", className)}
            {...props}
        />
    );
}

function AlertDialogTitle({ className, ...props }: Styled<ComponentProps<typeof AlertDialogTitlePart>>) {
    return (
        <AlertDialogTitlePart
            className={cn(
                "text-app-title text-app-ink leading-6 font-semibold tracking-[-0.01em] wrap-anywhere whitespace-normal",
                className
            )}
            {...props}
        />
    );
}

function AlertDialogDescription({ className, ...props }: Styled<ComponentProps<typeof AlertDialogDescriptionPart>>) {
    return (
        <AlertDialogDescriptionPart
            className={cn("text-app-body text-app-ink text-wrap *:[a]:underline *:[a]:underline-offset-3", className)}
            {...props}
        />
    );
}

function AlertDialogAction({ className, variant = "default", ...props }: ComponentProps<typeof Button>) {
    return <Button data-slot="alert-dialog-action" variant={variant} className={className} {...props} />;
}

function AlertDialogCancel({
    variant = "secondary",
    size = "default",
    ...props
}: Styled<ComponentProps<typeof AlertDialogClose>> & Pick<ComponentProps<typeof Button>, "variant" | "size">) {
    return <AlertDialogClose render={<Button variant={variant} size={size} />} {...props} />;
}

export { AlertDialogTrigger } from "@ui-sdk/react/alert-dialog";
export {
    AlertDialog,
    AlertDialogAction,
    AlertDialogBody,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
};
