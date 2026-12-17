import { Cancel01Icon } from "@hugeicons/core-free-icons";
import { HugeiconsIcon } from "@hugeicons/react";
import { Dialog } from "panelui-web/dialog";
import type { ComponentProps } from "react";
import { useIntlayer } from "react-intlayer";

import { DialogContent as AppDialogContent } from "@/components/ui/dialog-content";
import { cn } from "@/lib/utils";

const CLOSE_BUTTON =
    "text-app-muted hover:bg-app-hover hover:text-app-ink focus-visible:ring-app-tint/25 absolute end-4 top-4 z-10 grid size-8 place-items-center rounded-full outline-none transition-colors focus-visible:ring-3";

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
