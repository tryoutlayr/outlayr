import { useIntlayer } from "react-intlayer";

import { SidebarTrigger } from "@/components/ui/sidebar";

import { AccountSheet, NotificationsBell } from "./account-menu";
import { usePhoneTabs } from "./phone-tabs";

export function MobileBar() {
    const { nav } = useIntlayer("dashboard");
    const tabs = usePhoneTabs();
    return (
        <header className="dash-mobile-bar bg-app-page sticky top-0 z-20 flex items-center gap-0.5 lg:hidden">
            {/* More opens the same drawer from the tab bar. */}
            {tabs ? null : (
                <SidebarTrigger className="text-muted-foreground hover:text-app-ink size-11" label={nav.open.value} />
            )}
            <div className="ms-auto flex items-center gap-0.5">
                <NotificationsBell />
                <AccountSheet />
            </div>
        </header>
    );
}
