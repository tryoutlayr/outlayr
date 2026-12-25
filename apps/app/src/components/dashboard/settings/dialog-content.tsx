import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Dialog } from "panelui-web/dialog";
import type { ComponentProps } from "react";
import { useIntlayer } from "react-intlayer";

import { DialogContent as AppDialogContent } from "@/components/ui/dialog-content";
import { cn } from "@/lib/utils";

import { CLOSE_BUTTON } from "./dialog-footer";

type AppDialogContentProps = ComponentProps<typeof AppDialogContent>;

/** PanelUI dialogs in Settings opt into the same single surface and flat footer. */
export function SettingsDialogContent({
    children,
    className,
    ...props
}: Omit<AppDialogContentProps, "showClose" | "variant">) {
    const { close } = useIntlayer("dashboard-shell");
    return (
        <AppDialogContent
            {...props}
            className={cn("app-settings-dialog bg-app-group", className)}
            showClose={false}
            variant="plain"
        >
            {children}
            <Dialog.Close aria-label={close.value} className={CLOSE_BUTTON} type="button">
                <HugeiconsIcon icon={Cancel01Icon} size={16} strokeWidth={2} />
            </Dialog.Close>
        </AppDialogContent>
    );
}
