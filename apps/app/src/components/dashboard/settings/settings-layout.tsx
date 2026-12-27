import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useLocation } from "@tanstack/react-router";
import { useState } from "react";
import type { ReactNode } from "react";
import { useIntlayer } from "react-intlayer";

import { Sampled, useSample } from "@/components/dashboard/shell/sampled";

import { AboutSettings } from "./about/screen";
import { Account } from "./account";
import { Categories } from "./categories/screen";
import { Connections } from "./connections";
import { Currency } from "./currency";
import { DataSettings } from "./data/screen";
import { sectionIdOfPathname } from "./directory";
import { SettingsDraftProvider } from "./draft-guard-provider";
import { Email } from "./email";
import { SettingsFrameContext } from "./frame-context";
import { Invite } from "./invite";
import { FindSettingButton, SettingsNav } from "./nav";
import { Notifications } from "./notifications";
import { InSettings } from "./parts";
import { Plan } from "./plan";
import { Preferences } from "./preferences";
import { ProfileSettings } from "./profile";
import { SettingsSearchProvider } from "./search";
import { PhoneSectionBar } from "./section-select";
import { Sync } from "./sync";
import { Time } from "./time";
import { Usage } from "./usage";

export function SettingsLayout({ children }: { children: ReactNode }) {
    const { title } = useIntlayer("dashboard-settings");
    const pathname = useLocation({ select: (location) => location.pathname });
    const [actionSlot, setActionSlot] = useState<HTMLElement | null>(null);
    return (
        <SettingsSearchProvider>
            <SettingsDraftProvider>
                <SettingsFrameContext value={{ actionSlot }}>
                    <div className="flex min-h-full min-w-0">
                        {/* The shell fills 62px with its workspace bar and 12px with its bottom inset. */}
                        <aside
                            data-settings-rail
                            className="border-app-rule sticky top-0 hidden h-[calc(100dvh-4.625rem)] w-[244px] shrink-0 flex-col self-start border-r pr-5 lg:flex"
                        >
                            <div className="flex h-[58px] shrink-0 items-center px-3">
                                <p className="text-app-title font-semibold">{title}</p>
                            </div>
                            <div className="px-3 pb-2">
                                <FindSettingButton />
                            </div>
                            <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-5">
                                <SettingsNav />
                            </div>
                        </aside>
                        <main className="@container min-w-0 flex-1 px-4 pt-2 pb-6 sm:px-6 sm:pt-3 lg:px-8">
                            <InSettings value>
                                <PhoneSectionBar setActionSlot={setActionSlot} />
                                <div
                                    className="app-settings-pane min-w-0"
                                    key={sectionIdOfPathname(pathname) ?? "overview"}
                                >
                                    {children}
                                </div>
                            </InSettings>
                        </main>
                    </div>
                </SettingsFrameContext>
            </SettingsDraftProvider>
        </SettingsSearchProvider>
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
