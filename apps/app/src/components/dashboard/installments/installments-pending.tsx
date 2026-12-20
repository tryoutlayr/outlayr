import { useLocation } from "@tanstack/react-router";

import { InstallmentDetailSkeleton, InstallmentsListSkeleton } from "./skeleton";

const DETAIL = /^\/installments\/[^/]+/u;

export function InstallmentsPending() {
    const path = useLocation({ select: (location) => location.pathname });
    return DETAIL.test(path) ? <InstallmentDetailSkeleton /> : <InstallmentsListSkeleton />;
}
