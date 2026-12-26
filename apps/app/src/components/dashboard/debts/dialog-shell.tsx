import type { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ResponsiveDialog } from "../responsive-dialog";

interface ShellProps {
    children?: ReactNode;
    description?: ReactNode;
    footer: ReactNode;
    footerLead?: ReactNode;
    initialFocus?: DialogPrimitive.Popup.Props["initialFocus"];
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}

function Shell({ alert, description, children, ...props }: ShellProps & { alert: boolean }) {
    const copy = useIntlayer("dashboard-debts-dialogs");
    return (
        <ResponsiveDialog
            {...props}
            alert={alert}
            closeLabel={copy.actions.close.value}
            footerAlign="end"
            opener="alert-dialog-content"
        >
            {alert ? (description ?? children) : children}
        </ResponsiveDialog>
    );
}

/** A 512px form on desktop and a bottom Drawer on phones. */
export function DebtShell(props: ShellProps) {
    return <Shell {...props} alert={false} />;
}

/** A 448px AlertDialog without a close icon on desktop and an alert Drawer on phones. */
export function DebtConfirm(props: ShellProps) {
    return <Shell {...props} alert />;
}
