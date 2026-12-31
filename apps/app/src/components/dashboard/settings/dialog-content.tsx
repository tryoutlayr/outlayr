import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import type { ComponentProps } from "react";
import { useIntlayer } from "react-intlayer";

import { DialogClose, DialogContent } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

import { CLOSE_BUTTON } from "./dialog-footer";

/** Settings dialogs with their own body and footer take the same single surface and flat footer. */
export function SettingsDialogContent({
    children,
    className,
    ...props
}: Omit<ComponentProps<typeof DialogContent>, "showCloseButton" | "variant">) {
    const { close } = useIntlayer("dashboard-shell");
    return (
        <DialogContent
            {...props}
            className={cn("app-settings-dialog bg-app-group", className)}
            showCloseButton={false}
            variant="plain"
        >
            {children}
            <DialogClose aria-label={close.value} className={CLOSE_BUTTON}>
                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
            </DialogClose>
        </DialogContent>
    );
}
