import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ResponsiveDialog } from "../responsive-dialog";

export { usePhoneDialog } from "../budgets/dialogs/shell";

interface ShellProps {
    children: ReactNode;
    /** The form's own dialog is asking a question, so it reads as an alert and hides its close button. */
    confirming?: boolean;
    description?: ReactNode;
    finalFocus?: () => HTMLElement | null | boolean;
    footer: ReactNode;
    footerLead?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}

// Schedule forms restore focus to the surviving row after a write, even when the menu opener is gone.
function RecurringDialog(props: ShellProps & { alert: boolean }) {
    const copy = useIntlayer("dashboard-recurring-dialogs");
    return (
        <ResponsiveDialog
            {...props}
            bodyClassName="[&_[data-slot=input-group]]:h-app-control"
            closeLabel={copy.actions.close.value}
            inert={!props.open}
            opener="alert-dialog-content"
        />
    );
}

export function FormShell(props: ShellProps) {
    return <RecurringDialog {...props} alert={false} />;
}

export function ConfirmShell(props: ShellProps) {
    return <RecurringDialog {...props} alert />;
}
