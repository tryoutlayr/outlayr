import { createFileRoute } from "@tanstack/react-router";

import { SettingsOverview } from "@/components/dashboard/settings/overview";
import { pageHead } from "@/lib/route-title";

export const Route = createFileRoute("/_account/_app/settings/")({
    head: pageHead("settings"),
    component: SettingsOverview,
});
