import { Outlet, createFileRoute } from "@tanstack/react-router";

export const Route = createFileRoute("/_account/_app/import")({ component: Import });

function Import() {
    return <Outlet />;
}
