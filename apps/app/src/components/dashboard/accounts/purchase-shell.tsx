import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { ResponsiveDialog } from "../responsive-dialog";

export function PurchaseShell(props: {
    children: ReactNode;
    footer: ReactNode;
    footerLead?: ReactNode;
    headerAction?: ReactNode;
    note?: ReactNode;
    onClose: () => void;
    onExited?: () => void;
    open: boolean;
    title: ReactNode;
}) {
    const copy = useIntlayer("dashboard-purchase");
    return <ResponsiveDialog {...props} layout="actions" closeLabel={copy.close.value} inert={!props.open} />;
}
