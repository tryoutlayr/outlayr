import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { Toast } from "panelui-web/toast";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { AboutSettings } from "./about/screen";
import { Account } from "./account";
import { Categories } from "./categories/screen";
import { settingsToasts } from "./categories/write";
import { Connections } from "./connections";
import { Currency } from "./currency";
import { DataSettings } from "./data/screen";
import { Email } from "./email";
import { Invite } from "./invite";
import { SettingsNav } from "./nav";
import { Notifications } from "./notifications";
import { InSettings } from "./parts";
import { Plan } from "./plan";
import { Preferences } from "./preferences";
import { ProfileSettings } from "./profile";
import { Sync } from "./sync";
import { Time } from "./time";
import { Usage } from "./usage";

export function SettingsLayout({ children }: { children: ReactNode }) {
    const { title } = useIntlayer("dashboard-settings");
    return (
        <Toast.Provider position="bottom-center" toastManager={settingsToasts}>
            <div className="flex min-h-full min-w-0">
                {/* The shell fills 62px with its workspace bar and 12px with its bottom inset. */}
                <aside className="border-app-rule sticky top-0 flex h-[calc(100dvh-4.625rem)] w-52 shrink-0 flex-col self-start border-r pr-4.5 max-lg:hidden">
                    <h1 className="text-app-compact flex h-15.5 shrink-0 items-center px-3 font-semibold">{title}</h1>
                    <div className="min-h-0 flex-1 overflow-y-auto pb-5">
                        <SettingsNav />
                    </div>
                </aside>
                <main className="@container min-w-0 flex-1 px-4 pt-2 pb-6 sm:px-6 sm:pt-3 xl:px-8">
                    <InSettings value>{children}</InSettings>
                </main>
            </div>
        </Toast.Provider>
    );
}

const SECTIONS = {
    about: AboutSettings,
    account: Account,
    categories: Categories,
    connections: Connections,
    currency: Currency,
    data: DataSettings,
    invite: Invite,
    preferences: Preferences,
    time: Time,
    email: Email,
    notifications: Notifications,
    plan: Plan,
    profile: ProfileSettings,
    sync: Sync,
    usage: Usage,
} as const;

const unanswered = new QueryClient({ defaultOptions: { queries: { enabled: false } } });

const isSection = (name: string | undefined): name is keyof typeof SECTIONS => name !== undefined && name in SECTIONS;

export function SettingsPending() {
    const { loadingLabel } = useIntlayer("dashboard");
    const sample = useSample();
    const name = useLocation({ select: (location) => location.pathname.split("/")[2] });
    const Section = isSection(name) ? SECTIONS[name] : undefined;
    return (
        <QueryClientProvider client={unanswered}>
            <SettingsLayout>
                {Section ? (
                    <Sampled label={loadingLabel.value} sample={sample}>
                        <Section />
                    </Sampled>
                ) : (
                    <SettingsNav list />
                )}
            </SettingsLayout>
        </QueryClientProvider>
    );
}
